import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, expect, inject, onTestFinished, test } from "vitest";
import config from "../../config.js";
import type { Database } from "../connection.js";
import { migrate } from "../migrate.js";
import { connectAsOwner, openTestDatabase } from "../test-support/test-database.js";

const BROKEN = "9999_broken.sql";
const UPGRADE_SCHEMA = "probe_upgrade";
const BEFORE_STORED_BALANCE = ["0001_initial_schema.sql", "0002_ledger_entry_matches_cause.sql"];
const STORED_BALANCE = "0003_stored_balance.sql";

let sql: Database;
let directory: string;

beforeAll(async () => {
    sql = await connectAsOwner();
    directory = await mkdtemp(join(tmpdir(), "migrations-"));
    await writeFile(join(directory, BROKEN), "create table probe_half_migrated (id integer);\nselect 1 / 0;\n");
});

afterAll(async () => {
    await rm(directory, { recursive: true });
    await sql.end();
});

test("applied migrations are not applied again", async () => {
    expect((await migrate(sql))._unsafeUnwrap()).toEqual([]);

    const recorded = await sql /* sql */ `select name, applied_at from schema_migrations`;
    expect(recorded).toContainEqual({
        name: "0001_initial_schema.sql",
        applied_at: expect.any(Date) as Date,
    });
});

test("a failing migration leaves no partial change and no record", async () => {
    const result = await migrate(sql, pathToFileURL(directory + sep));

    expect(result._unsafeUnwrapErr().message).toContain(`Migration ${BROKEN} failed`);
    const [left] = await sql /* sql */ `
    select
      to_regclass('public.probe_half_migrated') is not null as table_exists,
      exists (select 1 from schema_migrations where name = ${BROKEN}) as recorded
  `;
    expect(left).toEqual({ table_exists: false, recorded: false });
});

/**
 * One connection whose statements work on an empty schema of their own, so tables can stand as at an
 * earlier migration while those of the other tests stay as they are. The schema goes with the test.
 */
async function connectToEmptySchema(): Promise<Database> {
    const probe = (await openTestDatabase(inject("testDatabaseOwnerUrl"), 1))._unsafeUnwrap();
    onTestFinished(async () => {
        await probe /* sql */ `drop schema if exists ${probe(UPGRADE_SCHEMA)} cascade`;
        await probe.end();
    });
    await probe /* sql */ `create schema ${probe(UPGRADE_SCHEMA)}`;
    await probe /* sql */ `set search_path to ${probe(UPGRADE_SCHEMA)}`;
    return probe;
}

/** Applies these migrations of the store, after the ones that the schema has already. */
async function applyMigrationFiles(probe: Database, names: string[]): Promise<string[]> {
    const files = await mkdtemp(join(tmpdir(), "migrations-"));
    onTestFinished(() => rm(files, { recursive: true }));
    for (const name of names) await copyFile(new URL(name, config.paths.migrationsDirectory), join(files, name));
    return (await migrate(probe, pathToFileURL(files + sep)))._unsafeUnwrap();
}

test("the stored balance migration fills the column from the entries that exist", async () => {
    const probe = await connectToEmptySchema();
    expect(await applyMigrationFiles(probe, BEFORE_STORED_BALANCE)).toEqual(BEFORE_STORED_BALANCE);
    await probe /* sql */ `insert into buyer (id) values (1), (2)`;
    await probe /* sql */ `insert into catalog_item (id, name, price_cents) values ('keyboard', 'Keyboard', 8000)`;
    const [topup] = await probe<{ id: string }[]> /* sql */ `
    insert into topup (buyer_id, amount_cents, status, idempotency_key)
    values (1, 10000, 'confirmed', 'topup-key') returning id
  `;
    const [order] = await probe<{ id: string }[]> /* sql */ `
    insert into "order" (buyer_id, catalog_item_id, amount_cents, status, idempotency_key)
    values (1, 'keyboard', 8000, 'paid', 'order-key') returning id
  `;
    await probe /* sql */ `
    insert into ledger_entry (buyer_id, kind, amount_cents, topup_id, source)
    values (1, 'topup', 10000, ${topup!.id}, 'webhook')
  `;
    await probe /* sql */ `
    insert into ledger_entry (buyer_id, kind, amount_cents, order_id)
    values (1, 'order_payment', -8000, ${order!.id})
  `;

    expect(await applyMigrationFiles(probe, [STORED_BALANCE])).toEqual([STORED_BALANCE]);

    const buyers = await probe /* sql */ `select id, balance_cents from buyer order by id`;
    expect([...buyers]).toEqual([
        { id: 1, balance_cents: "2000" },
        { id: 2, balance_cents: "0" },
    ]);
    const entries = await probe /* sql */ `select amount_cents from ledger_entry order by id`;
    expect([...entries]).toEqual([{ amount_cents: 10000 }, { amount_cents: -8000 }]);
});
