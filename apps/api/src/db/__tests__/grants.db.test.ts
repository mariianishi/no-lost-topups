import { afterAll, beforeAll, expect, test } from "vitest";
import type { Database } from "../connection.js";
import { prepareDatabase } from "../setup.js";
import { connectAsApp, connectAsOwner, connectAsReadOnly } from "../test-support/test-database.js";

const INSUFFICIENT_PRIVILEGE = { code: "42501" };
const LATER_TABLE = "probe_granted_after_setup";

let owner: Database;
let app: Database;
let readOnly: Database;

beforeAll(async () => {
    owner = await connectAsOwner();
    app = await connectAsApp();
    readOnly = await connectAsReadOnly();
    await owner /* sql */ `drop table if exists ${owner(LATER_TABLE)}`;
    await owner /* sql */ `create table ${owner(LATER_TABLE)} (id integer)`;
});

afterAll(async () => {
    await owner /* sql */ `drop table if exists ${owner(LATER_TABLE)}`;
    await readOnly.end();
    await app.end();
    await owner.end();
});

/** What a table gets that a later migration creates as the owner. */
async function expectDefaultAccess(): Promise<void> {
    const table = app(LATER_TABLE);
    await expect(app /* sql */ `select * from ${table}`).resolves.toBeDefined();
    await expect(app /* sql */ `insert into ${table} (id) values (1)`).resolves.toMatchObject({ count: 1 });
    await expect(app /* sql */ `update ${table} set id = 2`).resolves.toBeDefined();
    await expect(app /* sql */ `delete from ${table}`).rejects.toMatchObject(INSUFFICIENT_PRIVILEGE);
    await expect(app /* sql */ `truncate ${table}`).rejects.toMatchObject(INSUFFICIENT_PRIVILEGE);

    const read = readOnly(LATER_TABLE);
    await expect(readOnly /* sql */ `select * from ${read}`).resolves.toBeDefined();
    for (const write of [
        () => readOnly /* sql */ `insert into ${read} (id) values (1)`,
        () => readOnly /* sql */ `update ${read} set id = 3`,
        () => readOnly /* sql */ `delete from ${read}`,
        () => readOnly /* sql */ `truncate ${read}`,
    ]) {
        await expect(write()).rejects.toMatchObject(INSUFFICIENT_PRIVILEGE);
    }
}

test("a table created after setup gets the default access", async () => {
    await expectDefaultAccess();
});

test("setup sets the grants again, and the ledger stays append-only", async () => {
    // A grant that setup has to take back.
    await owner /* sql */ `grant update, delete on ledger_entry to store_app`;

    (await prepareDatabase(owner))._unsafeUnwrap();

    await expect(app /* sql */ `update ledger_entry set amount_cents = amount_cents where false`).rejects.toMatchObject(
        INSUFFICIENT_PRIVILEGE,
    );
    await expect(app /* sql */ `delete from ledger_entry where false`).rejects.toMatchObject(INSUFFICIENT_PRIVILEGE);
    await expectDefaultAccess();
});
