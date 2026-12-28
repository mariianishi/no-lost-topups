import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { ResultAsync } from 'neverthrow';
import { afterAll, beforeAll, describe, expect, inject, test } from 'vitest';
import { withNamedDatabase, type Database } from './connection.js';
import { resetDatabase } from './reset.js';
import { CATALOG, DEMO_BUYER_ID } from './seed.js';
import { prepareDatabase } from './setup.js';
import { connectAsOwner } from './testing/test-database.js';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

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
 * The environment with every database URL variable replaced. The process environment wins over
 * .env, so none of them can still point a command at the demo database.
 */
function environment(appUrl: string, ownerUrl: string, superuserUrl: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    DATABASE_URL: appUrl,
    TEST_DATABASE_URL: appUrl,
    DATABASE_OWNER_URL: ownerUrl,
    TEST_DATABASE_OWNER_URL: ownerUrl,
    DATABASE_SUPERUSER_URL: superuserUrl,
  };
}

/** Runs a root script as a person would, with every database URL on the test database. */
async function run(script: 'db:setup' | 'db:reset'): Promise<string> {
  const ownerUrl = inject('testDatabaseOwnerUrl');
  const superuserUrl = new URL(inject('superuserUrl'));
  superuserUrl.pathname = new URL(ownerUrl).pathname;
  const { stdout } = await promisify(execFile)('pnpm', ['run', script], {
    cwd: ROOT,
    env: environment(inject('testDatabaseUrl'), ownerUrl, superuserUrl.href),
  });
  return stdout;
}

/** The databases a command said it worked on, from its log lines. */
function loggedDatabases(output: string): string[] {
  return output
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => (JSON.parse(line) as { database: string }).database);
}

/** Every row of every data table. */
async function readData(): Promise<Record<string, unknown[]>> {
  const tables = await sql<{ name: string }[]>`
    select relname as name from pg_class
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
      and relname <> 'schema_migrations'
  `;
  const data: Record<string, unknown[]> = {};
  for (const { name } of tables) {
    data[name] = [...(await sql`select * from ${sql(name)} order by 1`)];
  }
  return data;
}

async function addRowsToEveryTable(): Promise<void> {
  await sql`insert into buyer (id) values (2)`;
  await sql`insert into catalog_item (id, name, price_cents) values ('cable', 'Cable', 500)`;
  await sql`update catalog_item set price_cents = 1 where id = 'headphones'`;
  const [topup] = await sql<{ id: string }[]>`
    insert into topup (buyer_id, amount_cents, status, idempotency_key)
    values (${DEMO_BUYER_ID}, 5000, 'confirmed', 'topup-key') returning id
  `;
  const [order] = await sql<{ id: string }[]>`
    insert into "order" (buyer_id, catalog_item_id, amount_cents, status, idempotency_key)
    values (${DEMO_BUYER_ID}, 'phone-case', 3000, 'paid', 'order-key') returning id
  `;
  const [reconciliation] = await sql<{ id: string }[]>`
    insert into reconciliation_run (trigger) values ('manual') returning id
  `;
  await sql`
    insert into ledger_entry
      (buyer_id, kind, amount_cents, topup_id, source, reconciliation_run_id)
    values
      (${DEMO_BUYER_ID}, 'topup', 5000, ${topup!.id}, 'reconciliation', ${reconciliation!.id})
  `;
  await sql`
    insert into ledger_entry (buyer_id, kind, amount_cents, order_id)
    values (${DEMO_BUYER_ID}, 'order_payment', -3000, ${order!.id})
  `;
  await sql`insert into webhook_event (event_id, payload) values ('evt-1', '{}')`;
}

test('db:setup keeps the rows, and db:reset restores the seed', { timeout: 60_000 }, async () => {
  await addRowsToEveryTable();
  const before = await readData();
  expect(Object.values(before).filter((rows) => rows.length === 0)).toEqual([]);

  const setupOutput = await run('db:setup');

  // Also the check that the override works, before the destructive command runs.
  expect(loggedDatabases(setupOutput)).toEqual(['store_test']);
  expect(await readData()).toEqual(before);

  const resetOutput = await run('db:reset');

  expect(loggedDatabases(resetOutput)).toEqual(['store_test']);
  expect(await readData()).toEqual({
    buyer: [{ id: DEMO_BUYER_ID }],
    catalog_item: CATALOG,
    topup: [],
    order: [],
    reconciliation_run: [],
    ledger_entry: [],
    webhook_event: [],
  });
});

/** Runs a root script that may fail, and returns how it ended and all that it printed. */
function attempt(
  script: 'db:setup' | 'db:reset',
  env: NodeJS.ProcessEnv,
): Promise<{ exitCode: unknown; output: string }> {
  return new Promise((resolve) => {
    execFile('pnpm', ['run', script], { cwd: ROOT, env }, (error, stdout, stderr) => {
      resolve({ exitCode: error ? error.code : 0, output: stdout + stderr });
    });
  });
}

/**
 * The environment with every database URL on a path that names no existing database, and with a
 * parameter that sends the driver to the test database. Never to the demo database.
 */
function redirectedEnvironment(parameter: string, port?: string): NodeJS.ProcessEnv {
  const [app, owner, superuser] = [
    inject('testDatabaseUrl'),
    inject('testDatabaseOwnerUrl'),
    inject('superuserUrl'),
  ].map((url) => {
    const redirected = new URL(url);
    redirected.pathname = '/t27_other_test';
    redirected.searchParams.set(parameter, 'store_test');
    if (port) redirected.port = port;
    return redirected.href;
  });
  return environment(app!, owner!, superuser!);
}

describe.each(['dbname', 'database'])('a URL whose ?%s= names another database', (parameter) => {
  test('is refused by db:reset, which keeps every row', { timeout: 60_000 }, async () => {
    (await resetDatabase(sql))._unsafeUnwrap();
    await addRowsToEveryTable();
    const before = await readData();

    const { exitCode, output } = await attempt('db:reset', redirectedEnvironment(parameter));

    expect.soft(exitCode).not.toBe(0);
    expect.soft(output).not.toContain('t27_other_test');
    expect(await readData()).toEqual(before);
    expect(output).toContain('database URL');
  });

  test('is refused by db:setup before it connects', { timeout: 60_000 }, async () => {
    // Port 1: without the refusal it fails to connect, and creates no database.
    const { exitCode, output } = await attempt('db:setup', redirectedEnvironment(parameter, '1'));

    expect(exitCode).not.toBe(0);
    expect(output).toContain('database URL');
    expect(output).not.toContain('Cannot reach');
  });
});

type Work = (sql: Database) => ResultAsync<unknown, Error>;

// db:reset runs resetDatabase this way, and db:setup runs prepareDatabase this way.
test.each<[string, Work]>([
  ['resetDatabase', resetDatabase],
  ['prepareDatabase', prepareDatabase],
])(
  '%s does not run when the server is on another database than the URL names',
  async (_name, work) => {
    (await resetDatabase(sql))._unsafeUnwrap();
    await addRowsToEveryTable();
    const before = await readData();

    // A mismatch made by hand: the URL names store_test, and the caller expects another name.
    const result = await withNamedDatabase(inject('testDatabaseOwnerUrl'), 't27_other_test', work);

    expect(await readData()).toEqual(before);
    expect(result._unsafeUnwrapErr().message).toBe(
      'The server connected to another database than the database URL names',
    );
  },
);

test(
  'db:setup and db:reset refuse a malformed URL without printing it',
  {
    timeout: 60_000,
  },
  async () => {
    // Fake: the unencoded "/" makes "app:49213" the host, so the password would be printed.
    const url = 'postgres://app:49213/test-only-a@127.0.0.1:1/store_test';

    // db:setup first: it destroys nothing if the URL did not replace the one in .env.
    for (const script of ['db:setup', 'db:reset']) {
      const { exitCode, output } = await new Promise<{ exitCode: unknown; output: string }>(
        (resolve) => {
          execFile(
            'pnpm',
            ['run', script],
            { cwd: ROOT, env: environment(url, url, url) },
            (error, stdout, stderr) => {
              resolve({ exitCode: error ? error.code : 0, output: stdout + stderr });
            },
          );
        },
      );

      expect(exitCode).not.toBe(0);
      expect(output).toContain('database URL');
      expect(output).not.toContain('49213');
      expect(output).not.toContain('test-only');
    }
  },
);
