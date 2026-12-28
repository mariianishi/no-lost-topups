// The statements on the top-up table. Each runs on its own, so no transaction stays open while the
// operator is called.
import { ResultAsync } from "neverthrow";
import type { Database } from "./connection.js";
import { wrapError } from "./errors.js";

const COLUMNS = ["id", "amount_cents", "status", "status_reason", "operator_operation_id", "created_at"];

/**
 * Adds a pending top-up, or reads the one that already has the key. The unique key decides which of
 * two requests adds it.
 */
export function addOrFindTopup(
    sql: Database,
    { buyerId, amountCents, idempotencyKey }: NewTopup,
): ResultAsync<{ topup: Topup; created: boolean }, Error> {
    const run = async () => {
        const [added] = await sql<Topup[]> /* sql */ `
      insert into topup (buyer_id, amount_cents, idempotency_key)
      values (${buyerId}, ${amountCents}, ${idempotencyKey})
      on conflict (idempotency_key) do nothing
      returning ${sql(COLUMNS)}
    `;
        if (added) return { topup: added, created: true };
        // The app deletes no top-up, so the one that holds the key is there.
        const [found] = await sql<Topup[]> /* sql */ `
      select ${sql(COLUMNS)} from topup where idempotency_key = ${idempotencyKey}
    `;
        return { topup: found!, created: false };
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot add the top-up"));
}

/**
 * Records the operator payment of a top-up, unless one is recorded already, and returns the top-up
 * as it is now.
 */
export function setOperatorOperationId(sql: Database, topupId: string, operationId: string): ResultAsync<Topup, Error> {
    const run = async () => {
        const [updated] = await sql<Topup[]> /* sql */ `
      update topup set operator_operation_id = ${operationId}
      where id = ${topupId} and operator_operation_id is null
      returning ${sql(COLUMNS)}
    `;
        if (updated) return updated;
        const [current] = await sql<Topup[]> /* sql */ `select ${sql(COLUMNS)} from topup where id = ${topupId}`;
        return current!;
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot record the operator payment"));
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/** A top-up as the store shows it. */
export interface Topup {
    id: string;
    amount_cents: number;
    status: "pending" | "confirmed" | "failed";
    status_reason: "operator_declined" | "amount_mismatch" | "currency_mismatch" | "not_found" | null;
    operator_operation_id: string | null;
    created_at: Date;
}

export interface NewTopup {
    buyerId: number;
    amountCents: number;
    idempotencyKey: string;
}
