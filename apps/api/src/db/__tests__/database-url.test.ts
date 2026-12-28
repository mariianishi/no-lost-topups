import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { inspect } from "node:util";
import { describe, expect, test } from "vitest";
import { parseDatabaseUrl } from "../database-url.js";
import { checkTestDatabaseUrl } from "../test-database-guard.js";

const ROOT = fileURLToPath(new URL("../../../../../", import.meta.url));

const TEST_VARIABLES = ["TEST_DATABASE_URL", "TEST_DATABASE_OWNER_URL"];

/** Runs the database tests with one variable replaced. The process environment wins over .env. */
function runDatabaseTests(variable: string, url: string): Promise<{ exitCode: unknown; output: string }> {
    return new Promise((resolve) => {
        execFile(
            "pnpm",
            ["exec", "vitest", "run", "--project", "database"],
            { cwd: ROOT, env: { ...process.env, [variable]: url } },
            (error, stdout, stderr) => {
                resolve({ exitCode: error ? error.code : 0, output: stdout + stderr });
            },
        );
    });
}

// Every URL is fake and has an unencoded character in its password that ends the host part early.
// The host "app" or "test-only-d" does not exist, so nothing here can reach a real database.
const MALFORMED_URLS = [
    "postgres://app:49213/test-only-a@127.0.0.1:1/store",
    "postgres://app:49213/test-only-a@127.0.0.1:1/store_test",
    "postgres://app:49213/test-only-b?x@127.0.0.1:1/store",
    "postgres://app:49213/test-only-c#x@127.0.0.1:1/store",
    "postgres://app:pw@test-only-d/x@127.0.0.1:1/store",
];

/** Fails if any piece of a fake password is in the text. */
function expectNoPassword(text: string): void {
    expect(text).toContain("database URL");
    expect(text).not.toContain("49213");
    expect(text).not.toContain("test-only");
}

describe("a database URL with an unencoded password", () => {
    describe.each([
        ["parseDatabaseUrl", parseDatabaseUrl],
        ["checkTestDatabaseUrl", checkTestDatabaseUrl],
    ])("%s", (_name, read) => {
        test.each(MALFORMED_URLS)("refuses it without repeating it: %s", (url) => {
            const error = read(url)._unsafeUnwrapErr();

            // With the stack, the cause and every other field.
            expectNoPassword(inspect(error));
        });
    });

    // Without "//" the whole rest of the URL, password included, would be read as the database name.
    test.each(["postgres:app:test-only-e@127.0.0.1:1/store", "postgres:/app:49213/store_test"])(
        'is also refused without "//" after the scheme: %s',
        (url) => {
            expectNoPassword(inspect(parseDatabaseUrl(url)._unsafeUnwrapErr()));
        },
    );

    describe.each(TEST_VARIABLES)("in %s", (variable) => {
        test.each([
            "postgres://app:49213/test-only-a@127.0.0.1:1/store",
            "postgres://app:49213/test-only-a@127.0.0.1:1/store_test",
        ])("the database tests fail without printing it: %s", { timeout: 60_000 }, async (url) => {
            const { exitCode, output } = await runDatabaseTests(variable, url);

            expect(exitCode).not.toBe(0);
            expectNoPassword(output);
        });
    });
});

test.each(TEST_VARIABLES)(
    "the database tests refuse a %s that names no test database",
    { timeout: 60_000 },
    async (variable) => {
        // Port 1: a connection attempt would fail with another message.
        const url = "postgres://store_owner:test-only-f@127.0.0.1:1/store";

        const { exitCode, output } = await runDatabaseTests(variable, url);

        expect(exitCode).not.toBe(0);
        expect(output).toContain('Refusing the database "store": its name does not end with _test');
        expect(output).not.toContain("test-only");
    },
);

describe("a URL that the driver could read as another database or server", () => {
    const server = "postgres://store_owner:test-only-a@127.0.0.1:1";

    test.each([
        // The driver takes these over the path and the host, or sends them to the server.
        `${server}/t27_test?dbname=store`,
        `${server}/t27_test?database=store`,
        `${server}/t27_test?host=other`,
        `${server}/t27_test?port=2`,
        `${server}/t27_test?sslmode=require`,
        // Without a host, the driver takes one from the environment or falls back to localhost.
        "postgres:///t27_test",
        "postgres://store_owner:test-only-a@/t27_test",
        // The driver tries each host of a list.
        "postgres://store_owner:test-only-a@a,b/t27_test",
        // The driver decodes these, and the URL parser does not.
        `${server}/t27%5Ftest`,
        "postgres://store_owner:test-only-a@%61:1/t27_test",
        // The URL parser drops the tab, and reads the "#" as the end of the host. The driver keeps both.
        "postgres://store_owner:test-only-a@127.0.0.1\t:1/t27_test",
        "postgres://store_owner:test-only-a@127.0.0.1:1#x/t27_test",
        // The driver takes port 0 as no port.
        "postgres://store_owner:test-only-a@127.0.0.1:0/t27_test",
    ])("is refused without repeating it: %s", (url) => {
        const error = parseDatabaseUrl(url)._unsafeUnwrapErr();

        expect(error.message).toContain("database URL");
        expect(inspect(error)).not.toContain("test-only");
    });
});

describe("a well formed database URL", () => {
    test.each([
        ["postgres://app:test-only%2F%3F%23%40pw@127.0.0.1:5434/store_test", "127.0.0.1:5434"],
        ["postgresql://localhost/store_test", "localhost"],
    ])("is read: %s", (url, server) => {
        expect(parseDatabaseUrl(url)._unsafeUnwrap()).toEqual({ database: "store_test", server });
    });
});
