// POST /orders: pays for an item from the balance, or saves the order as rejected when the balance
// is too low.
import { logger } from "@no-lost-topups/shared/logger";
import { type } from "arktype";
import { Hono } from "hono";
import { err, ok, ResultAsync, safeTry, type Result } from "neverthrow";
import type { Database, Transaction } from "../db/connection.js";
import { toError } from "../db/errors.js";
import { appendLedgerEntry, getBalance } from "../db/ledger.js";
import { findOrder, insertOrder, lockBuyer, readPrice, type Order } from "../db/orders.js";
import { DEMO_BUYER_ID } from "../db/seed.js";
import { idempotencyKey } from "../idempotency-key.js";

// Postgres refuses a statement with a NUL in it.
const catalogItemId = type("string").narrow((id, context) => !id.includes("\0") || context.mustBe("plain text"));

const createOrderBody = type({
    // The price and the buyer are the store's to say, so a field that names them is refused.
    "+": "reject",
    catalog_item_id: catalogItemId,
    idempotency_key: idempotencyKey,
});

const FAILURE_STATUS = {
    invalid_request: 400,
    idempotency_key_conflict: 409,
    internal_error: 500,
} as const;

/**
 * Returns the order of the key, or adds it, paid with its ledger entry if the balance covers the
 * price. The key is looked up under the lock of the buyer, so of two requests with it the second
 * finds the order of the first.
 */
function payInTransaction(
    tx: Transaction,
    { catalog_item_id, idempotency_key }: CreateOrder,
): ResultAsync<Result<Answered, Failure>, Error> {
    return safeTry(async function* () {
        yield* lockBuyer(tx, DEMO_BUYER_ID);

        const saved = yield* findOrder(tx, idempotency_key);
        if (saved) {
            return ok(
                saved.catalog_item_id === catalog_item_id
                    ? ok({ order: saved, created: false })
                    : err<never, Failure>({ error: "idempotency_key_conflict", orderId: saved.id }),
            );
        }

        const price = yield* readPrice(tx, catalog_item_id);
        if (price === undefined) return ok(err<never, Failure>({ error: "invalid_request" }));

        const balance = yield* getBalance(tx, DEMO_BUYER_ID);
        const order = yield* insertOrder(tx, {
            buyerId: DEMO_BUYER_ID,
            catalogItemId: catalog_item_id,
            amountCents: price,
            status: balance >= price ? "paid" : "rejected",
            idempotencyKey: idempotency_key,
        });
        if (order.status === "paid") {
            yield* appendLedgerEntry(tx, {
                kind: "order_payment",
                orderId: order.id,
                buyerId: DEMO_BUYER_ID,
                amountCents: -price,
            });
        }
        return ok(ok({ order, created: true }));
    });
}

/** Runs the payment in a transaction of its own, which writes everything or nothing. */
function requestOrder(database: Database, request: CreateOrder): ResultAsync<Answered, Failure> {
    const transaction = database.begin(async (tx) => {
        const paid = await payInTransaction(tx, request);
        // A throw is what rolls the transaction back.
        if (paid.isErr()) throw paid.error;
        return paid.value;
    });

    return ResultAsync.fromPromise(transaction, toError)
        .mapErr(({ message }): Failure => ({ error: "internal_error", reason: message }))
        .andThen((answered) => answered);
}

export function createOrder({ database }: OrderOptions): Hono {
    const app = new Hono();

    app.post("/orders", async (context) => {
        const startedAt = performance.now();
        const duration = () => Math.round(performance.now() - startedAt);
        // A body that is not JSON is refused like a wrong one.
        const body = createOrderBody(await context.req.json<unknown>().catch(() => undefined));
        if (body instanceof type.errors) return context.json({ error: "invalid_request" }, 400);

        return requestOrder(database, body).match(
            ({ order, created }) => {
                logger.info(created ? `order ${order.status}` : "order repeated", {
                    order_id: order.id,
                    duration_ms: duration(),
                });
                return context.json(order, created ? 201 : 200);
            },
            ({ error, orderId, reason }) => {
                const level = error === "internal_error" ? "error" : "warn";
                logger[level]("order request failed", {
                    error,
                    ...(orderId && { order_id: orderId }),
                    ...(reason && { reason }),
                    duration_ms: duration(),
                });
                return context.json({ error }, FAILURE_STATUS[error]);
            },
        );
    });

    return app;
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface OrderOptions {
    database: Database;
}

type CreateOrder = typeof createOrderBody.infer;

interface Answered {
    order: Order;
    created: boolean;
}

interface Failure {
    error: "invalid_request" | "idempotency_key_conflict" | "internal_error";
    orderId?: string;
    reason?: string;
}
