// The processing of a saved event, in one transaction: the top-up, its ledger entry and the mark on
// the event are written together, or none of them.
import { logger } from "@no-lost-topups/shared/logger";
import { okAsync, ResultAsync } from "neverthrow";
import type { WebhookSettings } from "../config.js";
import type { Database, Transaction } from "../db/connection.js";
import { toError } from "../db/errors.js";
import { appendLedgerEntry } from "../db/ledger.js";
import { isRecordedElsewhere, lockTopup, updateTopup } from "../db/topups.js";
import { claimEvent, markInvalid, markProcessed, recordFailure, type ClaimedEvent } from "../db/webhook-events.js";
import { decideTopup, type Decision } from "../topup-decision.js";
import { readEvent, type WebhookEvent } from "./event.js";

/** For inside a transaction, where a throw is what rolls it back. */
async function orThrow<T>(result: ResultAsync<T, Error>): Promise<T> {
    const settled = await result;
    if (settled.isErr()) throw settled.error;
    return settled.value;
}

/** Writes what the event says to the top-up and the ledger, and marks the event processed. */
function applyEvent(
    tx: Transaction,
    { id }: ClaimedEvent,
    { payment }: WebhookEvent,
    now: Date,
): ResultAsync<Applied, Error> {
    return lockTopup(tx, payment.reference).andThen((topup) =>
        (topup ? isRecordedElsewhere(tx, payment.id, topup.id) : okAsync(false)).andThen((elsewhere) => {
            const decision = decideTopup({ source: "webhook" }, topup, payment, elsewhere);
            const applied: Applied = { topupId: topup?.id, notCredited: decision.notCredited };
            const write = topup
                ? updateTopup(tx, topup.id, {
                      ...decision.update,
                      ...(decision.recordOperationId && { operator_operation_id: payment.id }),
                  }).andThen(() =>
                      decision.credit
                          ? appendLedgerEntry(tx, {
                                kind: "topup",
                                topupId: topup.id,
                                ...decision.credit,
                                buyerId: topup.buyer_id,
                                amountCents: topup.amount_cents,
                            })
                          : okAsync(undefined),
                  )
                : okAsync(undefined);
            return write.andThen(() => markProcessed(tx, id, now)).map(() => applied);
        }),
    );
}

/** Counts a failed attempt on a claimed event: when the next one is due, or that it is stuck. */
async function recordAttempt(
    tx: Transaction,
    { maxAttempts, retryDelaysMs }: WebhookSettings,
    event: ClaimedEvent,
    reason: string,
    now: Date,
): Promise<Outcome> {
    const attempts = event.attempts + 1;
    const delay = retryDelaysMs[Math.min(attempts, retryDelaysMs.length) - 1]!;
    const nextAttemptAt = attempts < maxAttempts ? new Date(now.getTime() + delay) : undefined;
    await orThrow(recordFailure(tx, event.id, { attempts, reason, nextAttemptAt }));
    return { state: nextAttemptAt ? "failed" : "stuck", eventId: event.event_id, attempts, reason };
}

/** Handles a claimed event, in the transaction that claimed it. */
async function handleEvent(
    tx: Transaction,
    webhook: WebhookSettings,
    event: ClaimedEvent,
    now: Date,
): Promise<Outcome> {
    const eventId = event.event_id;

    const read = readEvent(event.payload);
    if (read.isErr()) {
        await orThrow(markInvalid(tx, event.id, read.error));
        return { state: "invalid", eventId, reason: read.error };
    }

    // In a savepoint, so a failed attempt is undone and recorded while the event is still locked.
    const applied = await ResultAsync.fromPromise(
        tx.savepoint((savepoint) => orThrow(applyEvent(savepoint, event, read.value, now))),
        toError,
    );
    if (applied.isOk()) return { state: "processed", eventId, ...applied.value };
    return recordAttempt(tx, webhook, event, applied.error.message, now);
}

function report(outcome: Outcome, durationMs: number): void {
    const fields = { event_id: outcome.eventId };
    switch (outcome.state) {
        case "invalid":
            logger.error("webhook invalid", { ...fields, reason: outcome.reason });
            break;
        case "failed":
            logger.warn("webhook processing failed", {
                ...fields,
                attempts: outcome.attempts,
                reason: outcome.reason,
                duration_ms: durationMs,
            });
            break;
        case "stuck":
            logger.error("webhook stuck", { ...fields, attempts: outcome.attempts, reason: outcome.reason });
            break;
        case "processed": {
            const processed = { ...fields, ...(outcome.topupId && { topup_id: outcome.topupId }) };
            if (outcome.notCredited) {
                logger.warn("webhook not credited", { ...processed, reason: outcome.notCredited });
            }
            logger.info("webhook processed", { ...processed, duration_ms: durationMs });
        }
    }
}

/**
 * Runs the work in a transaction of its own on the event, claimed first. Without an event to claim
 * the work does not run.
 */
function withClaimedEvent(
    database: Database,
    id: string,
    now: Date,
    work: (tx: Transaction, event: ClaimedEvent) => Promise<Outcome>,
): ResultAsync<Outcome | undefined, Error> {
    const transaction = database.begin(async (tx) => {
        const event = await orThrow(claimEvent(tx, id, now));
        return event && (await work(tx, event));
    });
    return ResultAsync.fromPromise(transaction, toError);
}

/**
 * Processes the saved event with this row id, if it is pending, due and not being processed. It
 * never rejects: a failure is recorded on the event, or logged if even that fails.
 */
export async function processEvent(
    { database, webhook, now = () => new Date() }: ProcessingOptions,
    id: string,
): Promise<void> {
    const startedAt = performance.now();
    const duration = () => Math.round(performance.now() - startedAt);
    const at = now();
    // Kept outside the transaction, so a failed one can still be logged under its event.
    let eventId: string | undefined;

    const handled = await withClaimedEvent(database, id, at, (tx, event) => {
        eventId = event.event_id;
        return handleEvent(tx, webhook, event, at);
    });
    if (handled.isOk()) {
        if (handled.value) report(handled.value, duration());
        return;
    }

    // The whole transaction failed and took its writes with it, so the attempt is counted in a
    // second one. The claim leaves alone an event that something else has handled meanwhile.
    const reason = handled.error.message;
    const recorded = await withClaimedEvent(database, id, at, (tx, event) =>
        recordAttempt(tx, webhook, event, reason, at),
    );
    const failure = () => ({ ...(eventId && { event_id: eventId }), reason, duration_ms: duration() });
    recorded.match(
        (outcome) => {
            if (outcome) report(outcome, duration());
            else logger.error("webhook processing failed", failure());
        },
        // The event is as it was, and a later sweep takes it up.
        ({ message }) => {
            logger.error("webhook attempt not recorded", { ...failure(), record_reason: message });
        },
    );
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface ProcessingOptions {
    database: Database;
    webhook: WebhookSettings;
    /** The clock that says when an event was received, is due and was processed. */
    now?: () => Date;
}

interface Applied {
    topupId: string | undefined;
    notCredited: Decision["notCredited"];
}

type Outcome = { eventId: string } & (
    | { state: "invalid"; reason: string }
    | ({ state: "processed" } & Applied)
    | { state: "failed" | "stuck"; attempts: number; reason: string }
);
