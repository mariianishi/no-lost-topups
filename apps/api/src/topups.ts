// POST /topups: saves a pending top-up, and then creates its payment at the operator.
import { logger } from "@no-lost-topups/shared/logger";
import { paymentFields } from "@no-lost-topups/shared/schemas";
import { type } from "arktype";
import { Hono } from "hono";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import type { Database } from "./db/connection.js";
import { DEMO_BUYER_ID } from "./db/seed.js";
import { addOrFindTopup, setOperatorOperationId, type Topup } from "./db/topups.js";
import { createOperatorPayment } from "./operator-payments.js";

// Postgres stores no NUL, and writes every unpaired surrogate as the same character, which would
// make one key out of different ones.
const idempotencyKey = type("1 <= string <= 200").narrow(
    (key, context) => (key.isWellFormed() && !key.includes("\0")) || context.mustBe("plain text"),
);

const createTopupBody = type({
    // A field that the store does not read, such as a currency, is refused and not ignored.
    "+": "reject",
    amount_cents: paymentFields.amountCents,
    idempotency_key: idempotencyKey,
});

const FAILURE_STATUS = {
    idempotency_key_conflict: 409,
    operator_unavailable: 503,
    internal_error: 500,
} as const;

/** Saves the top-up of the key, and creates its payment while it is pending and has none. */
function requestTopup(
    { database, operatorUrl, operatorTimeoutMs }: TopupOptions,
    { amount_cents, idempotency_key }: CreateTopup,
): ResultAsync<{ topup: Topup; created: boolean }, Failure> {
    const databaseFailed =
        (topupId?: string) =>
        ({ message }: Error): Failure => ({
            error: "internal_error",
            reason: message,
            ...(topupId && { topupId }),
        });

    return addOrFindTopup(database, {
        buyerId: DEMO_BUYER_ID,
        amountCents: amount_cents,
        idempotencyKey: idempotency_key,
    })
        .mapErr(databaseFailed())
        .andThen(({ topup, created }) => {
            const { id } = topup;
            if (topup.amount_cents !== amount_cents) {
                return errAsync<never, Failure>({ error: "idempotency_key_conflict", topupId: id });
            }
            if (topup.status !== "pending" || topup.operator_operation_id !== null) {
                return okAsync({ topup, created });
            }
            return createOperatorPayment(operatorUrl, { reference: id, amount_cents }, operatorTimeoutMs)
                .mapErr((error): Failure => ({ error, topupId: id }))
                .andThen((paymentId) => setOperatorOperationId(database, id, paymentId).mapErr(databaseFailed(id)))
                .map((current) => ({ topup: current, created }));
        });
}

export function createTopupRoutes(options: TopupOptions): Hono {
    const routes = new Hono();

    routes.post("/topups", async (context) => {
        const startedAt = performance.now();
        const duration = () => Math.round(performance.now() - startedAt);
        // A body that is not JSON is refused like a wrong one.
        const body = createTopupBody(await context.req.json<unknown>().catch(() => undefined));
        if (body instanceof type.errors) return context.json({ error: "invalid_request" }, 400);

        return requestTopup(options, body).match(
            ({ topup, created }) => {
                logger.info(created ? "topup created" : "topup repeated", {
                    topup_id: topup.id,
                    duration_ms: duration(),
                });
                return context.json(topup, created ? 201 : 200);
            },
            ({ error, topupId, reason }) => {
                const level = error === "internal_error" ? "error" : "warn";
                logger[level]("topup request failed", {
                    error,
                    ...(topupId && { topup_id: topupId }),
                    ...(reason && { reason }),
                    duration_ms: duration(),
                });
                return context.json({ error }, FAILURE_STATUS[error]);
            },
        );
    });

    return routes;
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface TopupOptions {
    database: Database;
    operatorUrl: string;
    /** How long one attempt of the operator call waits. */
    operatorTimeoutMs?: number;
}

type CreateTopup = typeof createTopupBody.infer;

interface Failure {
    error: "idempotency_key_conflict" | "operator_unavailable" | "internal_error";
    topupId?: string;
    reason?: string;
}
