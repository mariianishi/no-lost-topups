import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { WebhookSettings } from "../../config.js";
import type { Database } from "../../db/connection.js";
import { resetDatabase } from "../../db/reset.js";
import { APP_ROLE } from "../../db/roles.js";
import { connectAsApp, connectAsOwner } from "../../db/test-support/test-database.js";
import { processEvent } from "../process-event.js";
import { sweepEvents } from "../processor.js";
import {
    addEvent,
    addTopup,
    eventOf,
    eventRows,
    logged,
    NOW,
    SETTINGS,
    silenceLogger,
    topupOf,
} from "../test-support/webhook-fixtures.js";
import { ledgerRows } from "./test-support/ledger-rows.js";

// The app runs as store_app. The owner empties the tables, and revokes what makes an event fail.
let sql: Database;
let owner: Database;
let now: Date;

beforeAll(async () => {
    sql = await connectAsApp();
    owner = await connectAsOwner();
});

beforeEach(async () => {
    (await resetDatabase(owner))._unsafeUnwrap();
    silenceLogger();
    now = NOW;
});

afterEach(async () => {
    vi.restoreAllMocks();
    await owner /* sql */ `grant insert on ledger_entry to ${owner(APP_ROLE)}`;
    // The trigger goes with its function.
    await owner /* sql */ `drop function if exists refuse() cascade`;
});

afterAll(async () => {
    (await resetDatabase(owner))._unsafeUnwrap();
    await sql.end();
    await owner.end();
});

const sweep = (webhook: WebhookSettings = SETTINGS) => sweepEvents({ database: sql, webhook, now: () => now });

const later = (ms: number) => new Date(now.getTime() + ms);

/** An event that fails at every attempt, because its credit is refused. */
async function addFailingEvent(): Promise<string> {
    await owner /* sql */ `revoke insert on ledger_entry from ${owner(APP_ROLE)}`;
    const event = eventOf(await addTopup(sql));
    await addEvent(sql, event);
    return event.event_id;
}

/**
 * Makes the commit fail of a transaction that has updated an event which the condition matches.
 * Every statement in it succeeds, as with any deferred constraint.
 */
async function refuseAtCommit(condition: string): Promise<void> {
    await owner /* sql */ `
    create function refuse() returns trigger language plpgsql
    as $$ begin raise exception 'refused at commit'; end $$
  `;
    await owner.unsafe(/* sql */ `
    create constraint trigger refused_at_commit after update on webhook_event
    deferrable initially deferred for each row when (${condition}) execute function refuse()
  `);
}

/** Saves an event that would credit its top-up, under an id that the triggers here match. */
async function addRefusedEvent() {
    const topup = await addTopup(sql);
    const event = { ...eventOf(topup), event_id: `refused-${topup.id}` };
    const rowId = await addEvent(sql, event);
    return { topup, rowId, eventId: event.event_id };
}

/** Sweeps at every due time, and returns how long after each failed attempt the next one is due. */
async function failUntilStuck(webhook: WebhookSettings): Promise<number[]> {
    const waits: number[] = [];
    for (let attempt = 1; attempt <= webhook.maxAttempts; attempt += 1) {
        await sweep(webhook);
        const [row] = await eventRows(owner);
        expect(row).toMatchObject({ attempts: attempt });
        if (attempt === webhook.maxAttempts) return waits;

        expect(row).toMatchObject({ processing_state: "pending" });
        waits.push(row!.next_attempt_at.getTime() - now.getTime());
        // A millisecond before it is due, it is not tried.
        now = new Date(row!.next_attempt_at.getTime() - 1);
        await sweep(webhook);
        expect(await eventRows(owner)).toMatchObject([{ attempts: attempt }]);
        now = row!.next_attempt_at;
    }
    return waits;
}

test("a failing event is tried 5 times, 1, 5, 30 and 120 s apart, and is then stuck for good", async () => {
    const eventId = await addFailingEvent();

    const waits = await failUntilStuck(SETTINGS);

    expect(waits).toEqual([1_000, 5_000, 30_000, 120_000]);
    expect(await eventRows(owner)).toMatchObject([
        {
            processing_state: "stuck",
            attempts: 5,
            last_error: expect.stringContaining("permission denied") as string,
            processed_at: null,
        },
    ]);
    const someText: unknown = expect.any(String);
    expect(logged("error", "webhook stuck")).toEqual([{ event_id: eventId, attempts: 5, reason: someText }]);
    expect(logged("warn", "webhook processing failed")).toHaveLength(4);

    // Never again, however long after, and also when the cause is gone.
    await owner /* sql */ `grant insert on ledger_entry to ${owner(APP_ROLE)}`;
    now = later(3_600_000);
    await sweep();
    expect(await eventRows(owner)).toMatchObject([{ processing_state: "stuck", attempts: 5 }]);
    expect(await ledgerRows(owner)).toEqual([]);
});

test("past the end of the delays the last one repeats", async () => {
    await addFailingEvent();

    const waits = await failUntilStuck({ ...SETTINGS, maxAttempts: 4, retryDelaysMs: [1_000, 2_000] });

    expect(waits).toEqual([1_000, 2_000, 2_000]);
});

test("a failing event does not hold back another one", async () => {
    await addFailingEvent();
    // A declined payment writes no ledger entry, so it can be processed.
    const declined = eventOf(await addTopup(sql), { status: "failed" });
    await addEvent(sql, declined);

    await sweep();

    expect(await eventRows(owner)).toMatchObject([
        { processing_state: "pending", attempts: 1 },
        { event_id: declined.event_id, processing_state: "processed", attempts: 0 },
    ]);
});

test("a failure at the commit counts as an attempt, and after 5 the event is stuck", async () => {
    await refuseAtCommit("new.processing_state = 'processed'");
    const { topup, eventId } = await addRefusedEvent();

    const waits = await failUntilStuck(SETTINGS);

    expect(waits).toEqual([1_000, 5_000, 30_000, 120_000]);
    expect(await eventRows(owner)).toMatchObject([
        {
            processing_state: "stuck",
            attempts: 5,
            last_error: expect.stringContaining("refused at commit") as string,
            processed_at: null,
        },
    ]);
    // Nothing of the refused transactions stayed.
    expect(await topupOf(owner, topup.id)).toEqual(topup);
    expect(await ledgerRows(owner)).toEqual([]);
    const someText: unknown = expect.any(String);
    const aNumber: unknown = expect.any(Number);
    expect(logged("warn", "webhook processing failed")).toEqual(
        [1, 2, 3, 4].map((attempts) => ({ event_id: eventId, attempts, reason: someText, duration_ms: aNumber })),
    );
    expect(logged("error", "webhook stuck")).toEqual([{ event_id: eventId, attempts: 5, reason: someText }]);
});

test("events that fail at the commit make room in the sweep for the others", async () => {
    await refuseAtCommit("new.processing_state = 'processed' and new.event_id like 'refused-%'");
    // Their reference is no top-up of ours, so processing them only marks them processed.
    const payload = JSON.stringify(eventOf({ id: "no-topup", amount_cents: 5000 }));
    const rows = Array.from({ length: 101 }, (_, index) => ({
        event_id: index < 100 ? `refused-${index}` : "event-101",
        payload,
        next_attempt_at: new Date(NOW.getTime() - (200 - index) * 1_000),
    }));
    await owner /* sql */ `insert into webhook_event ${owner(rows)}`;

    await sweep();
    await sweep();

    const events = await eventRows(owner);
    expect(events.filter((event) => event.processing_state === "pending" && event.attempts === 1)).toHaveLength(100);
    expect(events.at(-1)).toMatchObject({ event_id: "event-101", processing_state: "processed" });
});

test("when the failed attempt cannot be recorded either, the event is left as it was", async () => {
    await refuseAtCommit("new.event_id like 'refused-%'");
    const { topup, eventId } = await addRefusedEvent();
    const before = await eventRows(owner);

    await sweep();

    expect(await eventRows(owner)).toEqual(before);
    expect(await topupOf(owner, topup.id)).toEqual(topup);
    expect(await ledgerRows(owner)).toEqual([]);
    const refused: unknown = expect.stringContaining("refused at commit");
    const aNumber: unknown = expect.any(Number);
    expect(logged("error", "webhook attempt not recorded")).toEqual([
        { event_id: eventId, reason: refused, record_reason: refused, duration_ms: aNumber },
    ]);
});

test("without a database the processing of an event logs that nothing was recorded, and ends", async () => {
    const ended = await connectAsApp();
    await ended.end();

    await processEvent({ database: ended, webhook: SETTINGS, now: () => now }, "1");

    const someText: unknown = expect.any(String);
    const aNumber: unknown = expect.any(Number);
    expect(logged("error", "webhook attempt not recorded")).toEqual([
        { reason: someText, record_reason: someText, duration_ms: aNumber },
    ]);
});

test("one sweep reads at most 100 events, the longest due first", async () => {
    await owner /* sql */ `
    insert into webhook_event (event_id, payload, next_attempt_at)
    select 'event-' || n, 'not JSON', ${NOW}::timestamptz - make_interval(secs => 200 - n)
    from generate_series(1, 101) as n
  `;

    await sweep();

    const pending = (await eventRows(owner)).filter((row) => row.processing_state === "pending");
    expect(pending.map((row) => row.event_id)).toEqual(["event-101"]);
});

test("a sweep without a database logs an error and ends", async () => {
    const ended = await connectAsApp();
    await ended.end();

    await sweepEvents({ database: ended, webhook: SETTINGS, now: () => now });

    const someText: unknown = expect.any(String);
    expect(logged("error", "webhook sweep failed")).toEqual([{ reason: someText }]);
});
