import { afterAll, beforeAll, expect, test } from "vitest";
import type { Database } from "../connection.js";
import { connectAsOwner, connectAsReadOnly } from "../test-support/test-database.js";

const INSUFFICIENT_PRIVILEGE = { code: "42501" };
const LATER_TABLE = "probe_created_after_setup";

let owner: Database;
let readOnly: Database;

beforeAll(async () => {
    owner = await connectAsOwner();
    readOnly = await connectAsReadOnly();
    await owner`drop table if exists ${owner(LATER_TABLE)}`;
});

afterAll(async () => {
    await owner`drop table if exists ${owner(LATER_TABLE)}`;
    await readOnly.end();
    await owner.end();
});

async function allTables(): Promise<{ name: string; column: string }[]> {
    // A column that can be assigned, so only the missing privilege can stop an UPDATE.
    return owner<{ name: string; column: string }[]>`
    select distinct on (c.relname) c.relname as name, a.attname as column
    from pg_class c
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
      and a.attidentity = ''
    order by c.relname, a.attnum
  `;
}

async function expectReadOnly(table: { name: string; column: string }): Promise<void> {
    const name = readOnly(table.name);
    const column = readOnly(table.column);

    await expect(readOnly`select * from ${name}`).resolves.toBeDefined();
    await expect(readOnly`insert into ${name} default values`).rejects.toMatchObject(INSUFFICIENT_PRIVILEGE);
    await expect(readOnly`update ${name} set ${column} = ${column} where false`).rejects.toMatchObject(
        INSUFFICIENT_PRIVILEGE,
    );
    await expect(readOnly`delete from ${name} where false`).rejects.toMatchObject(INSUFFICIENT_PRIVILEGE);
    await expect(readOnly`truncate ${name}`).rejects.toMatchObject(INSUFFICIENT_PRIVILEGE);
}

test("the read-only role reads every table and writes none", async () => {
    const [login] = await readOnly`select current_user as name`;
    const tables = await allTables();

    expect(login).toEqual({ name: "agent_readonly" });
    expect(tables.length).toBeGreaterThanOrEqual(8);
    for (const table of tables) await expectReadOnly(table);

    // The grants limit the role, not a setting that the session can switch off.
    await readOnly`set default_transaction_read_only = off`;
    for (const table of tables) await expectReadOnly(table);
});

test("a table created after setup can be read and not written", async () => {
    await owner`create table ${owner(LATER_TABLE)} (id integer)`;

    await expectReadOnly({ name: LATER_TABLE, column: "id" });
});

test("the read-only role creates nothing and has no special rights", async () => {
    await expect(readOnly`create table probe_by_read_only (id integer)`).rejects.toMatchObject(INSUFFICIENT_PRIVILEGE);
    await expect(readOnly`create temporary table probe_temporary (id integer)`).rejects.toMatchObject(
        INSUFFICIENT_PRIVILEGE,
    );
    const [role] = await readOnly`
    select rolsuper, rolcreatedb, rolcreaterole from pg_roles where rolname = current_user
  `;
    expect(role).toEqual({ rolsuper: false, rolcreatedb: false, rolcreaterole: false });
});
