// The statements on the top-up table. The ones that create a top-up run on their own, so no
// transaction stays open while the operator is called. The others run in the transaction of their
// caller.
import { okAsync, ResultAsync } from "neverthrow";
import type { Database, Transaction } from "./connection.js";
import { wrapError } from "./errors.js";

const COLUMNS = ["id", "amount_cents", "status", "status_reason", "operator_operation_id", "created_at"];

// The form of the ids that the database gives top-ups.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

/**
 * The ids of the next top-ups that a reconciliation run checks, oldest first: every pending one,
 * and the failed ones created at `failedSince` or later. `after` is the last id of the batch before.
 */
export function readTopupIdsToCheck(
    sql: Database,
    { failedSince, after, limit }: { failedSince: Date; after: string | undefined; limit: number },
): ResultAsync<string[], Error> {
    // The place of the last top-up is read from its row, which keeps the microseconds of its time.
    const later = after
        ? sql /* sql */ `and (created_at, id) > (select created_at, id from topup where id = ${after})`
        : sql /* sql */ ``;
    const run = async () => {
        const rows = await sql<{ id: string }[]> /* sql */ `
      select id from topup
      where status in ('pending', 'failed') and (status = 'pending' or created_at >= ${failedSince}) ${later}
      order by created_at, id
      limit ${limit}
    `;
        return rows.map((row) => row.id);
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot read the top-ups to check"));
}

/** Which of the ids are top-ups. Each must have the form of a top-up id, in lower case. */
export function readExistingTopupIds(sql: Database, ids: string[]): ResultAsync<Set<string>, Error> {
    if (ids.length === 0) return okAsync(new Set<string>());
    const run = async () => {
        const rows = await sql<{ id: string }[]> /* sql */ `select id from topup where id in ${sql(ids)}`;
        return new Set(rows.map((row) => row.id));
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot look up the top-ups"));
}

/** Whether the text has the form of a top-up id, so it can be looked up or logged as one. */
export function isTopupId(text: string): boolean {
    return UUID.test(text);
}

/** The top-up with this id, if there is one, with its row locked until the transaction ends. */
export function lockTopup(tx: Transaction, topupId: string): ResultAsync<LockedTopup | undefined, Error> {
    // The id may come from outside, and the database refuses a statement with one that is no UUID.
    if (!isTopupId(topupId)) return okAsync(undefined);
    const run = async () => {
        const [topup] = await tx<LockedTopup[]> /* sql */ `
      select ${tx(COLUMNS)}, buyer_id from topup where id = ${topupId} for update
    `;
        return topup;
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot lock the top-up"));
}

/** Whether another top-up than this one has recorded the operator payment. */
export function isRecordedElsewhere(
    tx: Transaction,
    operationId: string,
    topupId: string,
): ResultAsync<boolean, Error> {
    const run = async () => {
        const found = await tx /* sql */ `
      select 1 from topup where operator_operation_id = ${operationId} and id <> ${topupId}
    `;
        return found.length > 0;
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot look up the operator payment"));
}

/** Writes the columns that are given, and none if there is none. */
export function updateTopup(tx: Transaction, topupId: string, changes: TopupChanges): ResultAsync<void, Error> {
    if (Object.keys(changes).length === 0) return okAsync(undefined);
    const run = async () => {
        await tx /* sql */ `update topup set ${tx(changes)} where id = ${topupId}`;
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot update the top-up"));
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

export type LockedTopup = Topup & { buyer_id: number };

export type TopupChanges = Partial<Pick<Topup, "status" | "status_reason" | "operator_operation_id">>;

export interface NewTopup {
    buyerId: number;
    amountCents: number;
    idempotencyKey: string;
}
