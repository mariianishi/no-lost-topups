// POST /webhooks: checks the signature, saves the event, and answers. The event is processed after
// the answer.
import { createHash } from "node:crypto";
import { logger } from "@no-lost-topups/shared/logger";
import { Hono } from "hono";
import { ResultAsync } from "neverthrow";
import config from "../config.js";
import { toError } from "../db/errors.js";
import { saveEvent, type NewEvent } from "../db/webhook-events.js";
import { readEvent, readEventId, readTopupId } from "./event.js";
import { processEvent, type ProcessingOptions } from "./process-event.js";
import { checkSignature } from "./signature.js";

/** The row of a signed body. Whatever it holds, it can be saved. */
function toNewEvent(body: Buffer, payload: string, receivedAt: Date): NewEvent {
    const eventId = readEventId(payload);
    return {
        // A body without an id of its own is saved once, however often it comes.
        eventId: eventId ?? `sha256:${createHash("sha256").update(body).digest("hex")}`,
        operationId: readEvent(payload).match(
            (event) => event.payment.id,
            () => null,
        ),
        // Postgres stores no NUL in a text.
        payload: payload.replaceAll("\0", "\uFFFD"),
        invalidReason: eventId === undefined ? "no readable event_id" : null,
        dueAt: receivedAt,
    };
}

export function receiveWebhook(options: ProcessingOptions): Hono {
    const app = new Hono();
    const { database, webhook, now = () => new Date() } = options;

    app.post(config.webhook.path, async (context) => {
        const startedAt = performance.now();
        const duration = () => Math.round(performance.now() - startedAt);
        const receivedAt = now();
        const failed = (reason: string, eventId?: string) => {
            logger.error("webhook not saved", {
                ...(eventId && { event_id: eventId }),
                reason,
                duration_ms: duration(),
            });
            return context.json({ error: "internal_error" }, 500);
        };

        // The bytes as they came, which is what the operator signed.
        const bytes = await ResultAsync.fromPromise(context.req.arrayBuffer(), toError);
        if (bytes.isErr()) return failed(bytes.error.message);
        const body = Buffer.from(bytes.value);

        const signed = checkSignature(context.req.header(config.webhook.signatureHeader), body, webhook, receivedAt);
        const payload = body.toString("utf8");
        // Only for the log, which says what a webhook was about also when it is refused.
        const topupId = readTopupId(payload);
        const named = { ...(topupId && { topup_id: topupId }) };
        if (signed.isErr()) {
            const eventId = readEventId(payload);
            logger.warn("webhook rejected", {
                reason: signed.error,
                ...(eventId && { event_id: eventId }),
                ...named,
                duration_ms: duration(),
            });
            return context.json({ error: "invalid_signature" }, 401);
        }

        const event = toNewEvent(body, payload, receivedAt);
        return saveEvent(database, event).match(
            (rowId) => {
                logger.info("webhook received", {
                    event_id: event.eventId,
                    ...named,
                    duplicate: rowId === undefined,
                    duration_ms: duration(),
                });
                if (rowId !== undefined) {
                    if (event.invalidReason === null) {
                        // Not awaited, so the operator has its answer while the event is processed.
                        void processEvent(options, rowId);
                    } else {
                        logger.error("webhook invalid", { event_id: event.eventId, reason: event.invalidReason });
                    }
                }
                return context.json({ received: true });
            },
            ({ message }) => failed(message, event.eventId),
        );
    });

    return app;
}
