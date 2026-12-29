import { logger } from "@no-lost-topups/shared/logger";
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp, type AppOptions } from "../../app.js";
import type { Database } from "../../db/connection.js";
import { resetDatabase } from "../../db/reset.js";
import { connectAsApp, connectAsOwner } from "../../db/test-support/test-database.js";
import {
    addTopup,
    eventOf,
    logged,
    NOW,
    SECRET,
    SETTINGS,
    settled,
    signatureOf,
    silenceLogger,
    topupOf,
    type TopupRow,
} from "../../webhooks/test-support/webhook-fixtures.js";

// The app runs as store_app. The owner empties the tables, and sets what a test needs to find.
let sql: Database;
let owner: Database;

// An operator of this file's own, never the one of the stack.
let payments: Payment[];
/** Every request for payments, by its query. */
let queries: URLSearchParams[];
/** How many payments one page of the list holds, at most. */
let pageSize: number;
/** Runs before the answer to a request for payments. A number is the status to fail with. */
let before: (query: URLSearchParams) => number | undefined | Promise<number | undefined>;
let operatorUrl: string;

function answer(response: ServerResponse, status: number, body: unknown): void {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
}

async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    // The operator of these tests creates no payment, so a top-up stays without one.
    if (request.method !== "GET") return answer(response, 503, { error: "test_error" });
    const query = new URL(request.url!, "http://operator").searchParams;
    queries.push(query);
    const status = await before(query);
    if (status !== undefined) return answer(response, status, { error: "test_error" });

    const reference = query.get("reference");
    const found = payments.filter((payment) => reference === null || payment.reference === reference);
    const from = Number(query.get("cursor") ?? 0);
    const size = Math.min(pageSize, Number(query.get("limit") ?? pageSize));
    const next = from + size < found.length ? String(from + size) : null;
    answer(response, 200, { payments: found.slice(from, from + size), next_cursor: next });
}

const operator = createServer((request, response) => {
    void handle(request, response);
});

beforeAll(async () => {
    sql = await connectAsApp();
    owner = await connectAsOwner();
    await new Promise<void>((resolve) => operator.listen(0, "127.0.0.1", resolve));
    operatorUrl = `http://127.0.0.1:${(operator.address() as AddressInfo).port}`;
});

beforeEach(async () => {
    (await resetDatabase(owner))._unsafeUnwrap();
    payments = [];
    queries = [];
    pageSize = 100;
    before = () => undefined;
    silenceLogger();
});

afterEach(() => {
    vi.restoreAllMocks();
});

afterAll(async () => {
    operator.closeAllConnections();
    await new Promise((resolve) => operator.close(resolve));
    (await resetDatabase(owner))._unsafeUnwrap();
    await sql.end();
    await owner.end();
});

/** A payment of the operator for the top-up, succeeded as requested unless changed. */
const paymentOf = (reference: string, changes: Partial<Payment> = {}): Payment => ({
    id: `payment-of-${reference}`,
    reference,
    amount_cents: 5000,
    currency: "USD",
    status: "succeeded",
    created_at: new Date().toISOString(),
    ...changes,
});

/** Adds the payment, or replaces the one with its reference. */
function pay(reference: string, changes: Partial<Payment> = {}): Payment {
    const payment = paymentOf(reference, changes);
    payments = [...payments.filter((other) => other.reference !== reference), payment];
    return payment;
}

const app = (options: Partial<AppOptions> = {}) =>
    createApp({ database: sql, operatorUrl, webhook: SETTINGS, ...options });

async function send(path: string, init: RequestInit = {}, options: Partial<AppOptions> = {}) {
    const response = await app(options).request(path, init);
    return { status: response.status, body: await response.json() };
}

const startRun = (options?: Partial<AppOptions>) => send("/reconciliation/runs", { method: "POST" }, options);

/** A run that succeeds. */
async function run(): Promise<Run> {
    const response = await startRun();
    expect(response.status).toBe(201);
    return response.body as Run;
}

async function listRuns(query: Record<string, string> = {}): Promise<{ runs: Run[]; next_cursor: string | null }> {
    const response = await send(`/reconciliation/runs?${new URLSearchParams(query).toString()}`);
    expect(response.status).toBe(200);
    return response.body as { runs: Run[]; next_cursor: string | null };
}

/** Sends a signed webhook of the payment, and waits until it is processed. */
async function deliver({ id, reference }: Payment): Promise<void> {
    const body = JSON.stringify(eventOf({ id: reference, amount_cents: 5000 }, { id }));
    const response = await send(
        "/webhooks",
        { method: "POST", headers: { "operator-signature": signatureOf(body) }, body },
        { now: () => NOW },
    );
    expect(response).toEqual({ status: 200, body: { received: true } });
    await settled(owner);
}

const declined = { status: "failed", status_reason: "operator_declined" };

/** Adds a top-up that was created this many hours ago. */
async function addAged(hours: number, changes: Partial<TopupRow> = {}): Promise<TopupRow> {
    const topup = await addTopup(owner, changes);
    await owner /* sql */ `
    update topup set created_at = now() - make_interval(hours => ${hours}) where id = ${topup.id}
  `;
    return topup;
}

/** The status, reason and operator payment of the top-up. */
async function stateOf({ id }: { id: string }) {
    const { status, status_reason, operator_operation_id } = await topupOf(owner, id);
    return { status, status_reason, operator_operation_id };
}

const entries = () => owner<EntryRow[]> /* sql */ `
    select topup_id, amount_cents, source, reconciliation_run_id from ledger_entry order by id
  `;

const entriesOf = async ({ id }: { id: string }) => (await entries()).filter((entry) => entry.topup_id === id);

const runRows = () => owner<RunRow[]> /* sql */ `
    select id, trigger, started_at, finished_at, recovered_count from reconciliation_run order by id
  `;

const credit = (topup: { id: string }) => ({ topup_id: topup.id, amount_cents: 5000 });

const reconciled = (topup: { id: string }, runId: string) => ({
    ...credit(topup),
    source: "reconciliation",
    reconciliation_run_id: runId,
});

/** Everything the logger was given, as one text. */
const everyLine = () =>
    JSON.stringify([logger.info, logger.warn, logger.error].map((method) => vi.mocked(method).mock.calls));

const aNumber: unknown = expect.any(Number);
const someText: unknown = expect.any(String);
const aTime: unknown = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/);

describe("what a run does with a pending top-up", () => {
    test("one run confirms what the operator has as paid, and flags the others", async () => {
        // Saved as pending, with no operator id, because the operator answers 503.
        const created = await send("/topups", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ amount_cents: 5000, idempotency_key: randomUUID() }),
        });
        expect(created).toEqual({ status: 503, body: { error: "operator_unavailable" } });
        const [saved] = await owner<TopupRow[]> /* sql */ `select * from topup`;
        expect(saved).toMatchObject({ status: "pending", operator_operation_id: null });
        const lost = saved!;
        const unknown = await addTopup(sql);
        const refused = await addTopup(sql);
        const processing = await addTopup(sql);
        const otherAmount = await addTopup(sql);
        const otherCurrency = await addTopup(sql);
        const lostPayment = pay(lost.id);
        pay(refused.id, { status: "failed" });
        pay(processing.id, { status: "processing" });
        pay(otherAmount.id, { amount_cents: 6000 });
        pay(otherCurrency.id, { currency: "EUR" });

        const first = await run();

        expect(first).toEqual({
            id: "1",
            trigger: "manual",
            started_at: aTime,
            finished_at: aTime,
            recovered_count: 1,
            recovered: [credit(lost)],
        });
        expect(await stateOf(lost)).toEqual({
            status: "confirmed",
            status_reason: null,
            operator_operation_id: lostPayment.id,
        });
        expect(await entries()).toEqual([reconciled(lost, first.id)]);
        expect(await stateOf(unknown)).toEqual({
            status: "pending",
            status_reason: "not_found",
            operator_operation_id: null,
        });
        expect(await stateOf(refused)).toMatchObject({ status: "failed", status_reason: "operator_declined" });
        expect(await stateOf(processing)).toMatchObject({ status: "pending", status_reason: null });
        expect(await stateOf(otherAmount)).toMatchObject({ status: "pending", status_reason: "amount_mismatch" });
        expect(await stateOf(otherCurrency)).toMatchObject({ status: "pending", status_reason: "currency_mismatch" });
        const notCredited = (topup: TopupRow, reason: string, paid = true) => ({
            run_id: first.id,
            topup_id: topup.id,
            ...(paid && { payment_id: `payment-of-${topup.id}` }),
            reason,
        });
        expect(logged("warn", "reconciliation not credited")).toEqual(
            expect.arrayContaining([
                notCredited(unknown, "not_found", false),
                notCredited(refused, "operator_declined"),
                notCredited(processing, "processing"),
                notCredited(otherAmount, "amount_mismatch"),
                notCredited(otherCurrency, "currency_mismatch"),
            ]),
        );
        expect(logged("warn", "reconciliation not credited")).toHaveLength(5);
        expect(logged("info", "reconciliation run finished")).toEqual([
            { run_id: first.id, trigger: "manual", checked: 6, listed: 5, recovered_count: 1, duration_ms: aNumber },
        ]);
        expect(everyLine()).not.toContain(SECRET);
        expect(everyLine()).not.toContain("postgres://");

        await deliver(lostPayment);
        expect(await entries()).toEqual([reconciled(lost, first.id)]);

        const matching = [unknown, otherAmount, otherCurrency].map((topup) => ({ topup, payment: pay(topup.id) }));

        const second = await run();

        expect(second.recovered_count).toBe(3);
        expect(second.recovered).toEqual([credit(unknown), credit(otherAmount), credit(otherCurrency)]);
        for (const { topup, payment } of matching) {
            expect(await stateOf(topup)).toEqual({
                status: "confirmed",
                status_reason: null,
                operator_operation_id: payment.id,
            });
        }
        expect(await entries()).toHaveLength(4);
    });

    test("a payment that the store cannot read is skipped, and the others are still checked", async () => {
        const unreadable = await addAged(2);
        const paid = await addAged(1);
        pay(unreadable.id, { status: "refunded" });
        pay(paid.id);

        const result = await run();

        expect(result.recovered).toEqual([credit(paid)]);
        expect(await stateOf(unreadable)).toMatchObject({ status: "pending", status_reason: null });
        expect(logged("warn", "reconciliation not credited")).toContainEqual({
            run_id: result.id,
            topup_id: unreadable.id,
            reason: "unreadable_payment",
        });
    });
});

describe("what a run does with a finished top-up", () => {
    test("only a failed one of the last 24 hours is upgraded, and a confirmed one never changes", async () => {
        const recent = await addAged(23, declined);
        const old = await addAged(25, declined);
        const otherAmount = await addAged(1, declined);
        const unknown = await addAged(1, declined);
        const confirmed = await addAged(1, { status: "confirmed" });
        pay(recent.id);
        pay(old.id);
        pay(otherAmount.id, { amount_cents: 6000 });
        pay(confirmed.id, { status: "failed" });

        const result = await run();

        expect(result.recovered).toEqual([credit(recent)]);
        expect(await stateOf(recent)).toMatchObject({ status: "confirmed", status_reason: null });
        expect(await entriesOf(recent)).toEqual([reconciled(recent, result.id)]);
        for (const topup of [old, otherAmount, unknown]) {
            expect(await stateOf(topup)).toMatchObject(declined);
            expect(await entriesOf(topup)).toEqual([]);
        }
        expect(await stateOf(confirmed)).toMatchObject({ status: "confirmed", status_reason: null });
        expect(await entriesOf(confirmed)).toHaveLength(1);
        const asked = queries.flatMap((query) => query.get("reference") ?? []);
        expect(asked.sort()).toEqual([recent.id, otherAmount.id, unknown.id].sort());
    });

    test("a listed payment that names no top-up is logged, and changes nothing", async () => {
        const orphan = pay(randomUUID());
        const nameless = pay("not-a-top-up");

        const result = await run();

        expect(result).toMatchObject({ recovered_count: 0, recovered: [] });
        expect(await entries()).toEqual([]);
        expect(logged("warn", "reconciliation not credited")).toEqual(
            [orphan, nameless].map(({ id, reference }) => ({
                run_id: result.id,
                payment_id: id,
                reference,
                reason: "no_topup",
            })),
        );
    });
});

describe("while and after a run", () => {
    test("a second run is refused, and a webhook can confirm the waiting top-up", async () => {
        const topup = await addTopup(sql);
        const payment = pay(topup.id);
        const asked = Promise.withResolvers<void>();
        const released = Promise.withResolvers<void>();
        before = async () => {
            asked.resolve();
            await released.promise;
            return undefined;
        };
        const running = startRun();
        await asked.promise;

        const second = await startRun();
        await deliver(payment);
        released.resolve();
        const first = await running;

        expect(second).toEqual({ status: 409, body: { error: "reconciliation_in_progress" } });
        expect(first).toMatchObject({ status: 201, body: { recovered_count: 0, recovered: [] } });
        expect(await runRows()).toHaveLength(1);
        expect(await entries()).toEqual([{ ...credit(topup), source: "webhook", reconciliation_run_id: null }]);
        // The lock is free again.
        expect((await run()).id).toBe("2");
    });

    test("an operator that fails partway ends the run, and what was credited stays", async () => {
        const oldest = await addAged(3);
        const middle = await addAged(2);
        const newest = await addAged(1);
        for (const topup of [oldest, middle, newest]) pay(topup.id);
        before = (query) => (query.get("reference") === oldest.id ? undefined : 500);

        const response = await startRun();

        expect(response).toEqual({ status: 503, body: { error: "operator_unavailable" } });
        expect(await runRows()).toMatchObject([{ id: "1", finished_at: null, recovered_count: 1 }]);
        expect(await entries()).toEqual([reconciled(oldest, "1")]);
        for (const topup of [middle, newest]) {
            expect(await stateOf(topup)).toEqual({
                status: "pending",
                status_reason: null,
                operator_operation_id: null,
            });
        }
        // Three attempts for the second top-up, and no call for the third.
        expect(queries.map((query) => query.get("reference"))).toEqual([oldest.id, middle.id, middle.id, middle.id]);
        expect(logged("error", "reconciliation run failed")).toEqual([
            {
                run_id: "1",
                trigger: "manual",
                checked: 1,
                listed: 0,
                recovered_count: 1,
                error: "operator_unavailable",
                duration_ms: aNumber,
            },
        ]);
        before = () => undefined;

        const next = await run();

        expect(next.recovered).toEqual([credit(middle), credit(newest)]);
        expect((await listRuns()).runs).toEqual([
            next,
            {
                id: "1",
                trigger: "manual",
                started_at: aTime,
                finished_at: null,
                recovered_count: 1,
                recovered: [credit(oldest)],
            },
        ]);
    });

    test("an operator that does not answer in time ends the run", async () => {
        const topup = await addTopup(sql);
        before = () => sleep(500, undefined);

        const response = await startRun({ operatorTimeoutMs: 50 });

        expect(response).toEqual({ status: 503, body: { error: "operator_unavailable" } });
        expect(await stateOf(topup)).toMatchObject({ status: "pending", status_reason: null });
    });

    test("a database failure gets 500", async () => {
        const ended = await connectAsApp();
        await ended.end();

        const started = await startRun({ database: ended });
        const listed = await send("/reconciliation/runs", {}, { database: ended });

        expect(started).toEqual({ status: 500, body: { error: "internal_error" } });
        expect(listed).toEqual({ status: 500, body: { error: "internal_error" } });
        expect(logged("error", "reconciliation run failed")).toEqual([
            expect.objectContaining({ error: "internal_error", reason: someText }),
        ]);
    });
});

describe("how far a run and the list reach", () => {
    test("one run checks more top-ups than one batch holds", async () => {
        const rows = Array.from({ length: 101 }, () => ({
            buyer_id: 1,
            amount_cents: 5000,
            idempotency_key: randomUUID(),
        }));
        const added = await owner<{ id: string }[]> /* sql */ `insert into topup ${owner(rows)} returning id`;
        for (const { id } of added) pay(id);

        const result = await run();

        expect(result.recovered_count).toBe(101);
        expect(result.recovered).toHaveLength(101);
        expect(await entries()).toHaveLength(101);
    });

    test("the list of the operator is followed, since the start of the last successful run", async () => {
        pageSize = 2;
        const listed = Array.from({ length: 5 }, () => pay(randomUUID()));
        const failList = () => {
            before = () => 500;
        };
        const listings = () => queries.map((query) => [query.get("since"), query.get("cursor")]);

        failList();
        expect((await startRun()).status).toBe(503);
        before = () => undefined;
        queries = [];
        const first = await run();

        expect(listings()).toEqual([
            [null, null],
            [null, "2"],
            [null, "4"],
        ]);
        expect(logged("warn", "reconciliation not credited")).toHaveLength(listed.length);

        queries = [];
        const second = await run();

        expect(new Set(queries.map((query) => query.get("since")))).toEqual(new Set([first.started_at]));
        failList();
        expect((await startRun()).status).toBe(503);
        before = () => undefined;
        queries = [];
        await run();

        expect(new Set(queries.map((query) => query.get("since")))).toEqual(new Set([second.started_at]));
    });

    test("the list of runs holds the 20 newest, and a cursor to the older ones", async () => {
        const topup = await addTopup(sql);
        pay(topup.id);
        const made: Run[] = [];
        for (let count = 0; count < 21; count += 1) made.push(await run());

        const first = await listRuns();

        expect(first.runs).toEqual(made.slice(1).reverse());
        expect(first.next_cursor).toEqual(someText);
        const second = await listRuns({ cursor: first.next_cursor! });
        expect(second).toEqual({ runs: [made[0]], next_cursor: null });
        expect(second.runs[0]!.recovered).toEqual([credit(topup)]);
    });

    test("a list of exactly 20 runs has no next page", async () => {
        for (let count = 0; count < 20; count += 1) await run();

        const page = await listRuns();

        expect(page.runs).toHaveLength(20);
        expect(page.next_cursor).toBeNull();
    });

    test.each(["abc", "", "MQ!!", Buffer.from("0").toString("base64url"), "OTk5OTk5OTk5OTk5OTk5OTk5OTk"])(
        'the cursor "%s" gets 400',
        async (cursor) => {
            const response = await send(`/reconciliation/runs?cursor=${cursor}`);

            expect(response).toEqual({ status: 400, body: { error: "invalid_request" } });
        },
    );

    /** A run that recovers one new top-up. */
    async function recover(): Promise<Run> {
        const topup = await addTopup(sql);
        pay(topup.id);
        const made = await run();
        expect(made.recovered).toEqual([credit(topup)]);
        return made;
    }

    test("with recovered=true an old run that recovered is found behind 21 that did not", async () => {
        const recovering = await recover();
        for (let count = 0; count < 21; count += 1) await run();

        const filtered = await listRuns({ recovered: "true" });

        expect(filtered).toEqual({ runs: [recovering], next_cursor: null });
        expect((await listRuns()).runs.map(({ id }) => id)).not.toContain(recovering.id);
    });

    test("with recovered=true 21 runs that recovered are 20 and then 1, also one that did not finish", async () => {
        const made: Run[] = [];
        for (let count = 0; count < 21; count += 1) {
            made.push(await recover());
            await run();
        }
        // As a run that failed after its credit is left.
        await owner /* sql */ `update reconciliation_run set finished_at = null where id = ${made[1]!.id}`;
        made[1] = { ...made[1]!, finished_at: null };

        const first = await listRuns({ recovered: "true" });

        expect(first.runs).toEqual(made.slice(1).reverse());
        expect(first.next_cursor).toEqual(someText);
        const second = await listRuns({ recovered: "true", cursor: first.next_cursor! });
        expect(second).toEqual({ runs: [made[0]], next_cursor: null });
    });

    test.each(["false", "yes", ""])('recovered="%s" gets 400', async (recovered) => {
        const response = await send(`/reconciliation/runs?recovered=${recovered}`);

        expect(response).toEqual({ status: 400, body: { error: "invalid_request" } });
    });
});

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

interface Payment {
    id: string;
    reference: string;
    amount_cents: number;
    currency: string;
    status: string;
    created_at: string;
}

interface EntryRow {
    topup_id: string;
    amount_cents: number;
    source: string;
    reconciliation_run_id: string | null;
}

interface RunRow {
    id: string;
    trigger: string;
    started_at: Date;
    finished_at: Date | null;
    recovered_count: number;
}

interface Run {
    id: string;
    trigger: string;
    started_at: string;
    finished_at: string | null;
    recovered_count: number;
    recovered: { topup_id: string; amount_cents: number }[];
}
