// The statements of the payment of an order. All of them run in the transaction of their caller.
import { ResultAsync } from "neverthrow";
import type { Transaction } from "./connection.js";
import { wrapError } from "./errors.js";

const COLUMNS = ["id", "catalog_item_id", "amount_cents", "status", "created_at"];

/**
 * Locks the row of the buyer until the transaction ends, so their payments run one after another.
 * A new top-up only refers to the row, and does not wait for this lock. A credit changes the stored
 * balance in the row, and waits for it.
 */
export function lockBuyer(tx: Transaction, buyerId: number): ResultAsync<void, Error> {
    const run = async () => {
        await tx /* sql */ `select 1 from buyer where id = ${buyerId} for no key update`;
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot lock the buyer"));
}

export function findOrder(tx: Transaction, idempotencyKey: string): ResultAsync<Order | undefined, Error> {
    const run = async () => {
        const [order] = await tx<Order[]> /* sql */ `
      select ${tx(COLUMNS)} from "order" where idempotency_key = ${idempotencyKey}
    `;
        return order;
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot look up the order"));
}

/** The price of the catalog item, if there is such an item. */
export function readPrice(tx: Transaction, catalogItemId: string): ResultAsync<number | undefined, Error> {
    const run = async () => {
        const [item] = await tx<{ price_cents: number }[]> /* sql */ `
      select price_cents from catalog_item where id = ${catalogItemId}
    `;
        return item?.price_cents;
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot read the price"));
}

export function insertOrder(
    tx: Transaction,
    { buyerId, catalogItemId, amountCents, status, idempotencyKey }: NewOrder,
): ResultAsync<Order, Error> {
    const run = async () => {
        const [order] = await tx<Order[]> /* sql */ `
      insert into "order" (buyer_id, catalog_item_id, amount_cents, status, idempotency_key)
      values (${buyerId}, ${catalogItemId}, ${amountCents}, ${status}, ${idempotencyKey})
      returning ${tx(COLUMNS)}
    `;
        return order!;
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot add the order"));
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/** An order as the store shows it. */
export interface Order {
    id: string;
    catalog_item_id: string;
    amount_cents: number;
    status: "paid" | "rejected";
    created_at: Date;
}

export interface NewOrder {
    buyerId: number;
    catalogItemId: string;
    amountCents: number;
    status: Order["status"];
    idempotencyKey: string;
}
