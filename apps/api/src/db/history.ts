// The read of the top-ups and orders of a buyer as one list, newest first. It runs in the
// transaction of its caller.
import { ResultAsync } from "neverthrow";
import type { Transaction } from "./connection.js";
import { wrapError } from "./errors.js";

/**
 * At most `limit` operations of the buyer that are older than the position, or the newest ones
 * without it. Operations of one time are ordered by id, descending. Each table is read newest first
 * and only as far as the limit, along its index on the buyer and the creation time.
 */
export function readOperations(
    tx: Transaction,
    buyerId: number,
    { after, limit }: { after: Position | undefined; limit: number },
): ResultAsync<Listed[], Error> {
    // The time goes in as the text of the position, and never as a JavaScript date, which would
    // drop its microseconds.
    const older = (table: "topup" | "order") =>
        after
            ? tx /* sql */ `
          and (${tx(`${table}.created_at`)}, ${tx(`${table}.id`)})
            < (${after.createdAt}::timestamptz, ${after.id}::uuid)
        `
            : tx /* sql */ ``;

    const run = async () => {
        const rows = await tx<OperationRow[]> /* sql */ `
      select *, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as exact_created_at
      from (
        (
          select topup.id, 'topup' as type, null::text as item_name, topup.amount_cents, topup.status,
            topup.status_reason as reason,
            coalesce(entry.amount_cents, 0) as balance_effect_cents,
            entry.source is not distinct from 'reconciliation' as recovered,
            topup.created_at
          from topup
          left join ledger_entry as entry on entry.topup_id = topup.id
          where topup.buyer_id = ${buyerId} ${older("topup")}
          order by topup.created_at desc, topup.id desc
          limit ${limit}
        )
        union all
        (
          select "order".id, 'order' as type, item.name as item_name, "order".amount_cents, "order".status,
            null::text as reason,
            coalesce(entry.amount_cents, 0) as balance_effect_cents,
            entry.source is not distinct from 'reconciliation' as recovered,
            "order".created_at
          from "order"
          join catalog_item as item on item.id = "order".catalog_item_id
          left join ledger_entry as entry on entry.order_id = "order".id
          where "order".buyer_id = ${buyerId} ${older("order")}
          order by "order".created_at desc, "order".id desc
          limit ${limit}
        )
      ) as operation
      order by created_at desc, id desc
      limit ${limit}
    `;
        return rows.map(({ exact_created_at, ...operation }) => ({
            operation,
            position: { createdAt: exact_created_at, id: operation.id },
        }));
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot read the history"));
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/** Where an operation is in the list. */
export interface Position {
    /** In UTC with all six digits of the second, as `2026-01-01T12:00:00.000001Z`. */
    createdAt: string;
    id: string;
}

/** A top-up or order as the history shows it. */
export interface Operation {
    id: string;
    type: "topup" | "order";
    /** The name of the ordered item, and null for a top-up. */
    item_name: string | null;
    amount_cents: number;
    status: "pending" | "confirmed" | "failed" | "paid" | "rejected";
    /** Why a top-up has its status, and null for every order. */
    reason: string | null;
    /** The signed amount of the ledger entry of the operation, or 0 without one. */
    balance_effect_cents: number;
    /** Whether a reconciliation run credited it. */
    recovered: boolean;
    created_at: Date;
}

/** An operation of the list, with its place in it. */
export interface Listed {
    operation: Operation;
    position: Position;
}

type OperationRow = Operation & {
    /** `created_at` as a Position holds it. */
    exact_created_at: string;
};
