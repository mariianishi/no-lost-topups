import { ResultAsync } from "neverthrow";
import { withDatabase, type Database } from "./connection.js";
import { maintenanceUrl } from "./database-url.js";
import { wrapError } from "./errors.js";
import { grantAccess } from "./grants.js";
import { migrate } from "./migrate.js";
import { createRole, OWNER_ROLE, ROLES, type RolePasswords } from "./roles.js";
import { insertSeedRows } from "./seed.js";
import { takeSetupLock } from "./setup-lock.js";

async function createDatabase(sql: Database, name: string): Promise<void> {
    const existing = await sql /* sql */ `select 1 from pg_database where datname = ${name}`;
    if (existing.length === 0) await sql /* sql */ `create database ${sql(name)}`;
    await sql /* sql */ `alter database ${sql(name)} owner to ${sql(OWNER_ROLE)}`;
}

/**
 * All that the superuser does: creates the roles and databases that are missing, sets the role
 * passwords again, and gives the databases to the owner. Safe to run again.
 */
export function setupRolesAndDatabases(
    superuserUrl: string,
    passwords: RolePasswords,
    databases: string[],
): ResultAsync<void, Error> {
    return withDatabase(maintenanceUrl(superuserUrl), (sql) => {
        const setup = async () => {
            // Setup runs take turns, because the roles belong to the whole server.
            await sql.begin(async (tx) => {
                await takeSetupLock(tx);
                for (const role of ROLES) await createRole(tx, role, passwords[role]);
            });
            for (const name of new Set(databases)) await createDatabase(sql, name);
        };
        return ResultAsync.fromPromise(setup(), wrapError("Cannot set up the roles and databases"));
    });
}

/**
 * Migrates, seeds and grants one database, on a connection of the owner. Safe to run again: it
 * keeps the existing rows. Returns the names of the migrations it applied.
 */
export function prepareDatabase(sql: Database): ResultAsync<string[], Error> {
    return migrate(sql).andThen((applied) => {
        const seedAndGrant = sql.begin(async (tx) => {
            await takeSetupLock(tx);
            await insertSeedRows(tx);
            await grantAccess(tx);
        });
        return ResultAsync.fromPromise(seedAndGrant, wrapError("Cannot seed the database and grant access to it")).map(
            () => applied,
        );
    });
}
