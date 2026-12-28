import type { Transaction } from "./connection.js";

/** Makes setup runs take turns until the end of the transaction. */
export async function takeSetupLock(tx: Transaction): Promise<void> {
    await tx /* sql */ `select pg_advisory_xact_lock(hashtext('no-lost-topups:setup'))`;
}
