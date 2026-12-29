// For tests only. The build leaves this directory out.
import { logger } from "@no-lost-topups/shared/logger";
import { createHmac, randomUUID } from "node:crypto";
import { expect, vi } from "vitest";
import type { WebhookSettings } from "../../config.js";
import type { Database } from "../../db/connection.js";
import { appendLedgerEntry } from "../../db/ledger.js";
import { DEMO_BUYER_ID } from "../../db/seed.js";
import { holdLock } from "../../db/test-support/locks.js";

export const SECRET = "test-only-webhook-secret";

/** The fixed clock of the tests. */
export const NOW = new Date("2026-01-01T12:00:00.000Z");

export const SETTINGS: WebhookSettings = {
    secret: SECRET,
    toleranceSeconds: 300,
    maxAttempts: 5,
    retryDelaysMs: [1_000, 5_000, 30_000, 120_000, 600_000],
    sweepIntervalMs: 1_000,
};

/** The header of the operator for this body, signed this many seconds after the fixed clock. */
export function signatureOf(body: string | Buffer, { secret = SECRET, offsetSeconds = 0 } = {}): string {
    const timestamp = Math.floor(NOW.getTime() / 1000) + offsetSeconds;
    const signature = createHmac("sha256", secret).update(`${timestamp}.`).update(body).digest("hex");
    return `t=${timestamp},v1=${signature}`;
}

/** An event that says the payment of the top-up succeeded as requested, unless changed. */
export function eventOf(topup: { id: string; amount_cents: number }, changes: Record<string, unknown> = {}) {
    return {
        event_id: randomUUID(),
        payment: {
            id: `payment-of-${topup.id}`,
            reference: topup.id,
            amount_cents: topup.amount_cents,
            currency: "USD",
            status: "succeeded",
            created_at: NOW.toISOString(),
            ...changes,
        },
    };
}

/** Adds a top-up of the demo buyer. A confirmed one gets its ledger entry. */
export async function addTopup(sql: Database, changes: Partial<TopupRow> = {}): Promise<TopupRow> {
    const row = {
        buyer_id: DEMO_BUYER_ID,
        amount_cents: 5000,
        status: "pending",
        status_reason: null,
        operator_operation_id: null,
        idempotency_key: randomUUID(),
        ...changes,
    };
    return sql.begin(async (tx) => {
        const [topup] = await tx<TopupRow[]> /* sql */ `insert into topup ${tx(row)} returning *`;
        if (topup!.status === "confirmed") {
            const entry = await appendLedgerEntry(tx, {
                kind: "topup",
                topupId: topup!.id,
                source: "webhook",
                buyerId: topup!.buyer_id,
                amountCents: topup!.amount_cents,
            });
            entry._unsafeUnwrap();
        }
        return topup!;
    });
}

export async function topupOf(sql: Database, id: string): Promise<TopupRow> {
    const [topup] = await sql<TopupRow[]> /* sql */ `select * from topup where id = ${id}`;
    return topup!;
}

/** Every saved event, oldest first. */
export const eventRows = (sql: Database) => sql<EventRow[]> /* sql */ `select * from webhook_event order by id`;

/** Saves a pending event, due at the fixed clock, as the receiver does, and returns its row id. */
export async function addEvent(sql: Database, event: { event_id: string }): Promise<string> {
    const row = { event_id: event.event_id, payload: JSON.stringify(event), next_attempt_at: NOW };
    const [added] = await sql<{ id: string }[]> /* sql */ `insert into webhook_event ${sql(row)} returning id`;
    return added!.id;
}

/** Waits until no saved event is still to be processed. */
export async function settled(sql: Database): Promise<void> {
    await vi.waitFor(
        async () => {
            const states = (await eventRows(sql)).map((row) => row.processing_state);
            expect(states).not.toContain("pending");
        },
        { timeout: 5_000, interval: 20 },
    );
}

/**
 * Every saved event, once each has been tried: it is no longer pending, or an attempt at it failed.
 * So none is still being processed, and a failed one is returned for the test to show.
 */
export async function triedEvents(sql: Database): Promise<EventRow[]> {
    return vi.waitFor(
        async () => {
            const rows = await eventRows(sql);
            const untried = rows.filter((row) => row.processing_state === "pending" && row.attempts === 0);
            expect(untried, "events that were not tried yet").toEqual([]);
            return [...rows];
        },
        { timeout: 5_000, interval: 5 },
    );
}

/** Keeps the row of the top-up locked until the returned function is called. */
export function lockTopupRow(sql: Database, id: string): Promise<() => Promise<void>> {
    return holdLock(sql, (tx) => tx /* sql */ `select 1 from topup where id = ${id} for update`);
}

/** Keeps the logger quiet, and records what is logged. */
export function silenceLogger(): void {
    vi.spyOn(logger, "info").mockImplementation(() => logger);
    vi.spyOn(logger, "warn").mockImplementation(() => logger);
    vi.spyOn(logger, "error").mockImplementation(() => logger);
}

/** The fields of every line of this level and message. */
export function logged(level: "info" | "warn" | "error", message: string): unknown[] {
    const calls = vi.mocked(logger[level]).mock.calls as unknown[][];
    return calls.filter((call) => call[0] === message).map((call) => call[1]);
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface TopupRow {
    id: string;
    buyer_id: number;
    amount_cents: number;
    status: string;
    status_reason: string | null;
    operator_operation_id: string | null;
    idempotency_key: string;
}

export interface EventRow {
    id: string;
    event_id: string;
    operator_operation_id: string | null;
    payload: string;
    processing_state: string;
    attempts: number;
    last_error: string | null;
    next_attempt_at: Date;
    processed_at: Date | null;
}
