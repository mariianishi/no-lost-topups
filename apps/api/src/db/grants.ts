// Every grant on the tables is here. Migrations hold none.
import type { Transaction } from "./connection.js";
import { APP_ROLE, READONLY_ROLE } from "./roles.js";

/**
 * Sets what the app and the read-only role may do in the connected database again. Runs as the
 * owner, after the migrations.
 */
export async function grantAccess(tx: Transaction): Promise<void> {
    const app = tx(APP_ROLE);
    const readOnly = tx(READONLY_ROLE);

    const [current] = await tx<{ database: string }[]> /* sql */ `select current_database() as database`;
    await tx /* sql */ `revoke temporary on database ${tx(current!.database)} from public`;
    await tx /* sql */ `revoke create on schema public from public, ${app}, ${readOnly}`;
    await tx /* sql */ `revoke all on all tables in schema public from ${app}, ${readOnly}`;
    await tx /* sql */ `revoke all on all sequences in schema public from ${app}, ${readOnly}`;
    await tx /* sql */ `grant usage on schema public to ${app}, ${readOnly}`;

    // What every table gets, the ones that later migrations create as the owner too.
    await tx /* sql */ `grant select, insert, update on all tables in schema public to ${app}`;
    await tx /* sql */ `grant select on all tables in schema public to ${readOnly}`;
    await tx /* sql */ `alter default privileges in schema public grant select, insert, update on tables to ${app}`;
    await tx /* sql */ `alter default privileges in schema public grant select on tables to ${readOnly}`;

    // The tables where the app gets less. The ledger is append-only.
    await tx /* sql */ `revoke update on ledger_entry from ${app}`;
    await tx /* sql */ `revoke insert, update on schema_migrations from ${app}`;
}
