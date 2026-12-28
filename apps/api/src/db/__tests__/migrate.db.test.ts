import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { Database } from "../connection.js";
import { migrate } from "../migrate.js";
import { connectAsOwner } from "../test-support/test-database.js";

const BROKEN = "9999_broken.sql";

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
