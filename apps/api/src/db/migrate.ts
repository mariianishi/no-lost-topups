import { readdir, readFile } from "node:fs/promises";
import { ResultAsync } from "neverthrow";
import type { Database } from "./connection.js";
import { wrapError } from "./errors.js";
import { takeSetupLock } from "./setup-lock.js";

// The same relative path from the sources and from the build.
export const MIGRATIONS_DIRECTORY = new URL("../../migrations/", import.meta.url);

/** Applies one file and records it in one transaction, unless it is already recorded. */
async function applyMigration(sql: Database, directory: URL, name: string): Promise<boolean> {
    const statements = await readFile(new URL(name, directory), "utf8");
    return sql.begin(async (tx) => {
        await takeSetupLock(tx);
        const recorded = await tx`select 1 from schema_migrations where name = ${name}`;
        if (recorded.length > 0) return false;
        await tx.unsafe(statements);
        await tx`insert into schema_migrations (name) values (${name})`;
        return true;
    });
}

async function applyMigrations(sql: Database, directory: URL): Promise<string[]> {
    await sql.begin(async (tx) => {
        await takeSetupLock(tx);
        await tx`
      create table if not exists schema_migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      )
    `;
    });

    const files = (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort();
    const applied: string[] = [];
    for (const name of files) {
        const isNew = await applyMigration(sql, directory, name).catch((cause: unknown) => {
            throw wrapError(`Migration ${name} failed`)(cause);
        });
        if (isNew) applied.push(name);
    }
    return applied;
}

/** Applies the migrations that are not recorded yet, in name order, and returns their names. */
export function migrate(sql: Database, directory: URL = MIGRATIONS_DIRECTORY): ResultAsync<string[], Error> {
    return ResultAsync.fromPromise(applyMigrations(sql, directory), wrapError("Cannot migrate the database"));
}
