import { execFile } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { ResultAsync } from "neverthrow";
import { afterAll, beforeAll, describe, expect, inject, onTestFinished, test } from "vitest";
import { withNamedDatabase, type Database } from "../connection.js";
import { resetDatabase } from "../reset.js";
import { CATALOG, DEMO_BUYER_ID } from "../seed.js";
import { prepareDatabase } from "../setup.js";
import { connectAsOwner } from "../test-support/test-database.js";

const ROOT = fileURLToPath(new URL("../../../../../", import.meta.url));
// fetch refuses port 1 before it opens a connection, so no operator can be reached there. A test
// that is about the operator starts a fake one, or takes a port that is closed.
const NO_OPERATOR = "http://127.0.0.1:1";

let sql: Database;

beforeAll(async () => {
    sql = await connectAsOwner();
    (await resetDatabase(sql))._unsafeUnwrap();
});

afterAll(async () => {
    (await resetDatabase(sql))._unsafeUnwrap();
    await sql.end();
});

/**
 * The environment with every database URL variable and the operator URL replaced. The process
 * environment wins over .env, so none of them can still point a command at the demo database or at
 * the running operator.
 */
function environment(
    appUrl: string,
    ownerUrl: string,
    superuserUrl: string,
    operatorUrl = NO_OPERATOR,
): NodeJS.ProcessEnv {
    return {
        ...process.env,
        OPERATOR_URL: operatorUrl,
        DATABASE_URL: appUrl,
        TEST_DATABASE_URL: appUrl,
        DATABASE_OWNER_URL: ownerUrl,
        TEST_DATABASE_OWNER_URL: ownerUrl,
        DATABASE_SUPERUSER_URL: superuserUrl,
    };
}

/** The environment with every database URL on the test database. */
function testEnvironment(operatorUrl?: string): NodeJS.ProcessEnv {
    const ownerUrl = inject("testDatabaseOwnerUrl");
    const superuserUrl = new URL(inject("superuserUrl"));
    superuserUrl.pathname = new URL(ownerUrl).pathname;
    return environment(inject("testDatabaseUrl"), ownerUrl, superuserUrl.href, operatorUrl);
}

/** Runs a root script as a person would, with every database URL on the test database. */
async function run(script: "db:setup" | "db:reset", operatorUrl?: string): Promise<string> {
    const { stdout } = await promisify(execFile)("pnpm", ["run", script], {
        cwd: ROOT,
        env: testEnvironment(operatorUrl),
    });
    return stdout;
}

/**
 * A stand-in for the mock operator on a free port. It answers POST /reset with the status, or not
 * at all, and records every request. It closes when the test ends.
 */
async function fakeOperator(status: number | "silent" = 204): Promise<{ url: string; requests: string[] }> {
    const requests: string[] = [];
    const server = createServer((request, response) => {
        requests.push(`${request.method} ${request.url}`);
        if (status === "silent") return;
        // Any other path answers 200, so a followed redirect would look like a success.
        const answer = request.url === "/reset" ? status : 200;
        response.writeHead(answer, answer === 302 ? { location: "/elsewhere" } : {}).end();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    onTestFinished(async () => {
        server.closeAllConnections();
        server.close();
        await once(server, "close");
    });
    return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests };
}

/** The data tables as db:reset leaves them. */
const SEEDED = {
    buyer: [{ id: DEMO_BUYER_ID, balance_cents: "0" }],
    catalog_item: CATALOG,
    topup: [],
    order: [],
    reconciliation_run: [],
    ledger_entry: [],
    webhook_event: [],
};

/** The databases a command said it worked on, from its log lines. */
function loggedDatabases(output: string): string[] {
    return output
        .split("\n")
        .filter((line) => line.startsWith("{"))
        .map((line) => (JSON.parse(line) as { database: string }).database);
}

/** Every row of every data table. */
async function readData(): Promise<Record<string, unknown[]>> {
    const tables = await sql<{ name: string }[]> /* sql */ `
    select relname as name from pg_class
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
      and relname <> 'schema_migrations'
  `;
    const data: Record<string, unknown[]> = {};
    for (const { name } of tables) {
        data[name] = [...(await sql /* sql */ `select * from ${sql(name)} order by 1`)];
    }
    return data;
}

async function addRowsToEveryTable(): Promise<void> {
    await sql /* sql */ `insert into buyer (id) values (2)`;
    await sql /* sql */ `insert into catalog_item (id, name, price_cents) values ('cable', 'Cable', 500)`;
    await sql /* sql */ `update catalog_item set price_cents = 1 where id = 'headphones'`;
    const [topup] = await sql<{ id: string }[]> /* sql */ `
    insert into topup (buyer_id, amount_cents, status, idempotency_key)
    values (${DEMO_BUYER_ID}, 5000, 'confirmed', 'topup-key') returning id
  `;
    const [order] = await sql<{ id: string }[]> /* sql */ `
    insert into "order" (buyer_id, catalog_item_id, amount_cents, status, idempotency_key)
    values (${DEMO_BUYER_ID}, 'phone-case', 3000, 'paid', 'order-key') returning id
  `;
    const [reconciliation] = await sql<{ id: string }[]> /* sql */ `
    insert into reconciliation_run (trigger) values ('manual') returning id
  `;
    await sql /* sql */ `
    insert into ledger_entry
      (buyer_id, kind, amount_cents, topup_id, source, reconciliation_run_id)
    values
      (${DEMO_BUYER_ID}, 'topup', 5000, ${topup!.id}, 'reconciliation', ${reconciliation!.id})
  `;
    await sql /* sql */ `
    insert into ledger_entry (buyer_id, kind, amount_cents, order_id)
    values (${DEMO_BUYER_ID}, 'order_payment', -3000, ${order!.id})
  `;
    await sql /* sql */ `insert into webhook_event (event_id, payload) values ('evt-1', '{}')`;
}

test("db:setup keeps the rows, and db:reset restores the seed", { timeout: 60_000 }, async () => {
    const operator = await fakeOperator();
    await addRowsToEveryTable();
    const before = await readData();
    expect(Object.values(before).filter((rows) => rows.length === 0)).toEqual([]);

    const setupOutput = await run("db:setup", operator.url);

    // Also the check that the override works, before the destructive command runs.
    expect(loggedDatabases(setupOutput)).toEqual(["store_test"]);
    expect(await readData()).toEqual(before);
    expect(operator.requests).toEqual([]);

    const resetOutput = await run("db:reset", operator.url);

    expect(loggedDatabases(resetOutput)).toEqual(["store_test"]);
    expect(await readData()).toEqual(SEEDED);
    expect(operator.requests).toEqual(["POST /reset"]);
});

/** Runs a root script that may fail, and returns how it ended and all that it printed. */
function attempt(
    script: "db:setup" | "db:reset",
    env: NodeJS.ProcessEnv,
): Promise<{ exitCode: unknown; output: string }> {
    return new Promise((resolve) => {
        execFile("pnpm", ["run", script], { cwd: ROOT, env }, (error, stdout, stderr) => {
            resolve({ exitCode: error ? error.code : 0, output: stdout + stderr });
        });
    });
}

/**
 * The environment with every database URL on a path that names no existing database, and with a
 * parameter that sends the driver to the test database. Never to the demo database.
 */
function redirectedEnvironment(
    parameter: string,
    { port, operatorUrl }: { port?: string; operatorUrl?: string } = {},
): NodeJS.ProcessEnv {
    const [app, owner, superuser] = [
        inject("testDatabaseUrl"),
        inject("testDatabaseOwnerUrl"),
        inject("superuserUrl"),
    ].map((url) => {
        const redirected = new URL(url);
        redirected.pathname = "/t27_other_test";
        redirected.searchParams.set(parameter, "store_test");
        if (port) redirected.port = port;
        return redirected.href;
    });
    return environment(app!, owner!, superuser!, operatorUrl);
}

describe.each(["dbname", "database"])("a URL whose ?%s= names another database", (parameter) => {
    test("is refused by db:reset, which keeps every row", { timeout: 60_000 }, async () => {
        (await resetDatabase(sql))._unsafeUnwrap();
        await addRowsToEveryTable();
        const before = await readData();

        const { exitCode, output } = await attempt("db:reset", redirectedEnvironment(parameter));

        expect.soft(exitCode).not.toBe(0);
        expect.soft(output).not.toContain("t27_other_test");
        expect(await readData()).toEqual(before);
        expect(output).toContain("database URL");
    });

    test("is refused by db:setup before it connects", { timeout: 60_000 }, async () => {
        // Port 1: without the refusal it fails to connect, and creates no database.
        const { exitCode, output } = await attempt("db:setup", redirectedEnvironment(parameter, { port: "1" }));

        expect(exitCode).not.toBe(0);
        expect(output).toContain("database URL");
        expect(output).not.toContain("Cannot reach");
    });
});

describe("db:reset and the operator", () => {
    /** Runs db:reset on a filled database, and expects it to reset the rows but not the operator. */
    async function expectOperatorNotReset(operatorUrl: string): Promise<string> {
        (await resetDatabase(sql))._unsafeUnwrap();
        await addRowsToEveryTable();

        const { exitCode, output } = await attempt("db:reset", testEnvironment(operatorUrl));

        expect(exitCode).not.toBe(0);
        expect(output).toContain("operator was not reset");
        expect(await readData()).toEqual(SEEDED);
        return output;
    }

    test.each([500, 302])(
        "db:reset fails when the operator answers %i, with the rows reset",
        { timeout: 60_000 },
        async (status) => {
            const operator = await fakeOperator(status);

            await expectOperatorNotReset(operator.url);

            expect(operator.requests).toEqual(["POST /reset"]);
        },
    );

    test("db:reset fails when no operator listens, with the rows reset", { timeout: 60_000 }, async () => {
        // A port from the operating system, closed again, so that fetch really tries to connect.
        const server = createServer().listen(0, "127.0.0.1");
        await once(server, "listening");
        const { port } = server.address() as AddressInfo;
        server.close();
        await once(server, "close");

        const output = await expectOperatorNotReset(`http://127.0.0.1:${port}`);

        expect(output).toContain(`ECONNREFUSED 127.0.0.1:${port}`);
    });

    test(
        "db:reset gives up on an operator that does not answer, with the rows reset",
        { timeout: 60_000 },
        async () => {
            const operator = await fakeOperator("silent");

            const output = await expectOperatorNotReset(operator.url);

            expect(output).toContain("timeout");
            expect(operator.requests).toEqual(["POST /reset"]);
        },
    );

    test.each<[string, (operatorUrl: string) => NodeJS.ProcessEnv]>([
        ["a refused database URL", (url) => redirectedEnvironment("dbname", { operatorUrl: url })],
        [
            "a database server that cannot be reached",
            (url) => {
                const [app, owner] = [inject("testDatabaseUrl"), inject("testDatabaseOwnerUrl")].map((databaseUrl) => {
                    const moved = new URL(databaseUrl);
                    moved.port = "1";
                    return moved.href;
                });
                return environment(app!, owner!, owner!, url);
            },
        ],
    ])("db:reset with %s sends the operator nothing", { timeout: 60_000 }, async (_name, env) => {
        const operator = await fakeOperator();

        const { exitCode } = await attempt("db:reset", env(operator.url));

        expect(exitCode).not.toBe(0);
        expect(operator.requests).toEqual([]);
    });
});

// db:reset runs resetDatabase this way, and db:setup runs prepareDatabase this way.
test.each<[string, Work]>([
    ["resetDatabase", resetDatabase],
    ["prepareDatabase", prepareDatabase],
])("%s does not run when the server is on another database than the URL names", async (_name, work) => {
    (await resetDatabase(sql))._unsafeUnwrap();
    await addRowsToEveryTable();
    const before = await readData();

    // A mismatch made by hand: the URL names store_test, and the caller expects another name.
    const result = await withNamedDatabase(inject("testDatabaseOwnerUrl"), "t27_other_test", work);

    expect(await readData()).toEqual(before);
    expect(result._unsafeUnwrapErr().message).toBe(
        "The server connected to another database than the database URL names",
    );
});

test(
    "db:setup and db:reset refuse a malformed URL without printing it",
    {
        timeout: 60_000,
    },
    async () => {
        // Fake: the unencoded "/" makes "app:49213" the host, so the password would be printed.
        const url = "postgres://app:49213/test-only-a@127.0.0.1:1/store_test";

        // db:setup first: it destroys nothing if the URL did not replace the one in .env.
        for (const script of ["db:setup", "db:reset"]) {
            const { exitCode, output } = await new Promise<{ exitCode: unknown; output: string }>((resolve) => {
                execFile(
                    "pnpm",
                    ["run", script],
                    { cwd: ROOT, env: environment(url, url, url) },
                    (error, stdout, stderr) => {
                        resolve({ exitCode: error ? error.code : 0, output: stdout + stderr });
                    },
                );
            });

            expect(exitCode).not.toBe(0);
            expect(output).toContain("database URL");
            expect(output).not.toContain("49213");
            expect(output).not.toContain("test-only");
        }
    },
);

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

type Work = (sql: Database) => ResultAsync<unknown, Error>;
