// The statements on the webhook_event table.
import { ResultAsync } from "neverthrow";
import type { Database, Transaction } from "./connection.js";
import { wrapError } from "./errors.js";

/**
 * Saves a received event, and returns the id of its row, or nothing if the event is saved already.
 * One with an invalid reason is saved as invalid, and is never processed.
 */
export function saveEvent(sql: Database, event: NewEvent): ResultAsync<string | undefined, Error> {
    const row = {
        event_id: event.eventId,
        operator_operation_id: event.operationId,
        payload: event.payload,
        processing_state: event.invalidReason === null ? "pending" : "invalid",
        last_error: event.invalidReason,
        next_attempt_at: event.dueAt,
    };
    const run = async () => {
        const [added] = await sql<{ id: string }[]> /* sql */ `
      insert into webhook_event ${sql(row)}
      on conflict (event_id) do nothing
      returning id
    `;
        return added?.id;
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot save the webhook event"));
}

/** The ids of pending events that are due, the longest due first. */
export function readDueEventIds(sql: Database, now: Date, limit: number): ResultAsync<string[], Error> {
    const run = async () => {
        const rows = await sql<{ id: string }[]> /* sql */ `
      select id from webhook_event
      where processing_state = 'pending' and next_attempt_at <= ${now}
      order by next_attempt_at
      limit ${limit}
    `;
        return rows.map((row) => row.id);
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot read the due webhook events"));
}

/**
 * The event, with its row locked until the transaction ends, if it is still pending and due. One
 * that another transaction holds is left to it.
 */
export function claimEvent(tx: Transaction, id: string, now: Date): ResultAsync<ClaimedEvent | undefined, Error> {
    const run = async () => {
        const [event] = await tx<ClaimedEvent[]> /* sql */ `
      select id, event_id, payload, attempts from webhook_event
      where id = ${id} and processing_state = 'pending' and next_attempt_at <= ${now}
      for update skip locked
    `;
        return event;
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot claim the webhook event"));
}

export function markProcessed(tx: Transaction, id: string, now: Date): ResultAsync<void, Error> {
    const run = async () => {
        await tx /* sql */ `
      update webhook_event set processing_state = 'processed', processed_at = ${now} where id = ${id}
    `;
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot mark the webhook event processed"));
}

export function markInvalid(tx: Transaction, id: string, reason: string): ResultAsync<void, Error> {
    const run = async () => {
        await tx /* sql */ `
      update webhook_event set processing_state = 'invalid', last_error = ${reason} where id = ${id}
    `;
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot mark the webhook event invalid"));
}

/** Records a failed attempt: when the next one is due, or that there is none. */
export function recordFailure(tx: Transaction, id: string, failure: FailedAttempt): ResultAsync<void, Error> {
    const changes = {
        attempts: failure.attempts,
        last_error: failure.reason,
        ...(failure.nextAttemptAt ? { next_attempt_at: failure.nextAttemptAt } : { processing_state: "stuck" }),
    };
    const run = async () => {
        await tx /* sql */ `update webhook_event set ${tx(changes)} where id = ${id}`;
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot record the failed attempt"));
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface NewEvent {
    eventId: string;
    /** The id that the operator gave the payment, if the event could be read. */
    operationId: string | null;
    /** The body as received. */
    payload: string;
    invalidReason: string | null;
    /** When the event is due to be processed. */
    dueAt: Date;
}

export interface ClaimedEvent {
    id: string;
    event_id: string;
    payload: string;
    attempts: number;
}

export interface FailedAttempt {
    /** How many attempts have failed, this one included. */
    attempts: number;
    reason: string;
    /** Without it the event is stuck, and is not tried again. */
    nextAttemptAt: Date | undefined;
}
