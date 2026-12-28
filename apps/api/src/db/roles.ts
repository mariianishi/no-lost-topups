import type { Transaction } from "./connection.js";
import { toError } from "./errors.js";

/** Owns the databases and tables. Migrates, seeds, grants and resets. */
export const OWNER_ROLE = "store_owner";
/** What the application connects as. */
export const APP_ROLE = "store_app";
/** What people and agents query with. */
export const READONLY_ROLE = "agent_readonly";

export const ROLES = [OWNER_ROLE, APP_ROLE, READONLY_ROLE] as const;

/**
 * Creates the role if it is missing, and sets its password again. The role can log in and has no
 * special right. Needs the superuser.
 */
export async function createRole(tx: Transaction, role: string, password: string): Promise<void> {
    const existing = await tx /* sql */ `select 1 from pg_roles where rolname = ${role}`;
    if (existing.length === 0) await tx /* sql */ `create role ${tx(role)}`;

    // Keeps the statement, and the password in it, out of the server log if it fails.
    await tx /* sql */ `set local log_min_error_statement = panic`;
    const setLogin = async () => {
        // ALTER ROLE takes no parameters, so the server quotes the password into the statement.
        const [alter] = await tx<{ statement: string }[]> /* sql */ `
      select format(
        'alter role %I with login nosuperuser nocreatedb nocreaterole noreplication nobypassrls password %L',
        ${role}::text,
        ${password}::text
      ) as statement
    `;
        await tx.unsafe(alter!.statement);
    };
    await setLogin().catch((error: unknown) => {
        // Not the error itself: it carries the statement, and the password in it, as a property.
        throw new Error(`Cannot set the password of the role ${role}: ${toError(error).message}`);
    });
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type RolePasswords = Record<(typeof ROLES)[number], string>;
