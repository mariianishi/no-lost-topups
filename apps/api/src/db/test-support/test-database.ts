// For tests only. The build leaves this directory out.
import { ResultAsync } from "neverthrow";
import { inject } from "vitest";
import { openDatabase, type Database } from "../connection.js";
import { wrapError } from "../errors.js";
import { READONLY_ROLE } from "../roles.js";
import { checkTestDatabaseName, checkTestDatabaseUrl } from "../test-database-guard.js";

/** Checks the database the server really connected to, which the URL alone does not prove. */
export function checkConnectedDatabase(sql: Database): ResultAsync<Database, Error> {
    const check = async () => {
        const [row] = await sql<{ name: string }[]> /* sql */ `select current_database() as name`;
        const checked = checkTestDatabaseName(row!.name);
        if (checked.isErr()) await sql.end();
        return checked.map(() => sql);
    };
    return ResultAsync.fromPromise(check(), wrapError("Cannot read the database name")).andThen((checked) => checked);
}

export function openTestDatabase(url: string, poolSize?: number): ResultAsync<Database, Error> {
    return checkTestDatabaseUrl(url)
        .asyncAndThen(() => openDatabase(url, poolSize))
        .andThen(checkConnectedDatabase);
}

/** A pool on the test database, as the owner: only to prepare, clean and add probe tables. */
export async function connectAsOwner(): Promise<Database> {
    return (await openTestDatabase(inject("testDatabaseOwnerUrl")))._unsafeUnwrap();
}

/** A pool on the test database, as the application connects. */
export async function connectAsApp(): Promise<Database> {
    return (await openTestDatabase(inject("testDatabaseUrl")))._unsafeUnwrap();
}

/** One connection to the test database, logged in as the read-only role. */
export async function connectAsReadOnly(): Promise<Database> {
    const url = new URL(inject("testDatabaseUrl"));
    url.username = READONLY_ROLE;
    url.password = encodeURIComponent(inject("readonlyPassword"));
    return (await openTestDatabase(url.href, 1))._unsafeUnwrap();
}
