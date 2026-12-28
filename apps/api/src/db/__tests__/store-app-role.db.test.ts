import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { Database } from "../connection.js";
import { resetDatabase } from "../reset.js";
import { DEMO_BUYER_ID } from "../seed.js";
import { connectAsApp, connectAsOwner } from "../test-support/test-database.js";

const INSUFFICIENT_PRIVILEGE = { code: "42501" };
// A table of the owner, so a statement that wrongly succeeds changes no real table.
const PROBE = "probe_owned_by_owner";
const TABLES = [
    "buyer",
    "catalog_item",
    "ledger_entry",
    "order",
    "reconciliation_run",
    "schema_migrations",
    "topup",
    "webhook_event",
];

let owner: Database;
let app: Database;

beforeAll(async () => {
    owner = await connectAsOwner();
    app = await connectAsApp();
    (await resetDatabase(owner))._unsafeUnwrap();
    await owner`drop table if exists ${owner(PROBE)}`;
    await owner`create table ${owner(PROBE)} (id integer)`;
});

afterAll(async () => {
    await owner`drop table if exists ${owner(PROBE)}`;
    (await resetDatabase(owner))._unsafeUnwrap();
    await app.end();
    await owner.end();
});

test("the app connects as store_app, which has no special rights and no membership", async () => {
    const [role] = await app`
    select rolname, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls,
      (select count(*)::int from pg_auth_members where member = pg_roles.oid) as memberships
    from pg_roles where rolname = current_user
  `;

    expect(role).toEqual({
        rolname: "store_app",
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolreplication: false,
        rolbypassrls: false,
        memberships: 0,
    });
});

test("the app reads every table, and inserts and updates the rows of the store", async () => {
    for (const table of TABLES) {
        await expect(app`select * from ${app(table)}`).resolves.toBeDefined();
    }

    await app`insert into buyer (id) values (2)`;
    await app`insert into catalog_item (id, name, price_cents) values ('cable', 'Cable', 500)`;
    const [topup] = await app<{ id: string }[]>`
    insert into topup (buyer_id, amount_cents, status, idempotency_key)
    values (${DEMO_BUYER_ID}, 5000, 'confirmed', 'app-topup') returning id
  `;
    const [order] = await app<{ id: string }[]>`
    insert into "order" (buyer_id, catalog_item_id, amount_cents, status, idempotency_key)
    values (${DEMO_BUYER_ID}, 'phone-case', 3000, 'paid', 'app-order') returning id
  `;
    const [run] = await app<{ id: string }[]>`
    insert into reconciliation_run (trigger) values ('manual') returning id
  `;
    await app`insert into webhook_event (event_id, payload) values ('app-event', '{}')`;
    await app`
    insert into ledger_entry
      (buyer_id, kind, amount_cents, topup_id, source, reconciliation_run_id)
    values (${DEMO_BUYER_ID}, 'topup', 5000, ${topup!.id}, 'reconciliation', ${run!.id})
  `;
    await app`
    insert into ledger_entry (buyer_id, kind, amount_cents, order_id)
    values (${DEMO_BUYER_ID}, 'order_payment', -3000, ${order!.id})
  `;

    const updates = [
        app`update buyer set id = 3 where id = 2`,
        app`update catalog_item set price_cents = 600 where id = 'cable'`,
        app`update topup set status = 'confirmed' where id = ${topup!.id}`,
        // Not its status, which its ledger entry holds it to.
        app`update "order" set catalog_item_id = 'keyboard' where id = ${order!.id}`,
        app`update reconciliation_run set recovered_count = 1 where id = ${run!.id}`,
        app`update webhook_event set attempts = 1 where event_id = 'app-event'`,
    ];
    for (const update of updates) expect((await update).count).toBe(1);
});

test("the app cannot update a ledger entry", async () => {
    await expect(app`update ledger_entry set amount_cents = amount_cents where false`).rejects.toMatchObject(
        INSUFFICIENT_PRIVILEGE,
    );
});

test.each(TABLES)("the app cannot delete from or truncate %s", async (table) => {
    await expect(app`delete from ${app(table)} where false`).rejects.toMatchObject(INSUFFICIENT_PRIVILEGE);
    await expect(app`truncate ${app(table)}`).rejects.toMatchObject(INSUFFICIENT_PRIVILEGE);
});

test("the app cannot write the record of the migrations", async () => {
    await expect(app`insert into schema_migrations (name) values ('probe.sql')`).rejects.toMatchObject(
        INSUFFICIENT_PRIVILEGE,
    );
    await expect(app`update schema_migrations set name = name where false`).rejects.toMatchObject(
        INSUFFICIENT_PRIVILEGE,
    );
});

describe("the app cannot", () => {
    test.each<[string, () => PromiseLike<unknown>]>([
        ["create a table", () => app`create table probe_by_app (id integer)`],
        ["create a temporary table", () => app`create temporary table probe_temporary (id integer)`],
        ["alter a table", () => app`alter table ${app(PROBE)} add column note text`],
        ["drop a table", () => app`drop table ${app(PROBE)}`],
        ["create a role", () => app`create role probe_role_by_app`],
        ["become the owner", () => app`set role store_owner`],
    ])("%s", async (_name, attempt) => {
        await expect(attempt()).rejects.toMatchObject(INSUFFICIENT_PRIVILEGE);
    });
});
