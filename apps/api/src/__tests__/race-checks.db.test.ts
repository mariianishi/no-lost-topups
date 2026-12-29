// The other race checks of the webhook and reconciliation paths. Each holds a real lock, or the
// answer of the operator, until both sides have arrived, so they overlap every time.
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { Database } from "../db/connection.js";
import { getBalance } from "../db/ledger.js";
import { resetDatabase } from "../db/reset.js";
import { DEMO_BUYER_ID } from "../db/seed.js";
import { holdLock, untilWaiting } from "../db/test-support/locks.js";
import { connectAsApp, connectAsOwner } from "../db/test-support/test-database.js";
import { createReconciliationJob, type ReconciliationJob } from "../reconciliation/job.js";
import { startFakeOperator, type FakeOperator } from "../test-support/fake-operator.js";
import { postRun, postWebhook, RECEIVED, type Answer } from "../test-support/store-requests.js";
import { ledgerRows } from "../webhooks/__tests__/test-support/ledger-rows.js";
import {
    addTopup,
    eventOf,
    lockTopupRow,
    logged,
    silenceLogger,
    topupOf,
    triedEvents,
} from "../webhooks/test-support/webhook-fixtures.js";

const TEST_MS = 30_000;
const HOOK_MS = 30_000;
const INTERVAL_MS = 200;
/** Longer than a test waits, so a held answer is never asked for a second time. */
const OPERATOR_TIMEOUT_MS = 10_000;

// The app runs as store_app, and the tests read as it. The owner only empties the tables and holds
// what a test needs to hold.
let sql: Database;
let owner: Database;
let operator: FakeOperator;

/** What a test holds, has started and has sent, which is ended after a failed one too. */
let releases: (() => unknown)[];
let jobs: ReconciliationJob[];
let requests: Promise<unknown>[];

beforeAll(async () => {
    sql = await connectAsApp();
    owner = await connectAsOwner();
    operator = await startFakeOperator();
}, HOOK_MS);

beforeEach(async () => {
    (await resetDatabase(owner))._unsafeUnwrap();
    operator.forget();
    releases = [];
    jobs = [];
    requests = [];
    silenceLogger();
}, HOOK_MS);

afterEach(async () => {
    // Off first, so no run follows the ones that the releases let finish.
    for (const job of jobs) job.setEnabled(false);
    await Promise.all(releases.map((release) => release()));
    await Promise.all(jobs.map((job) => job.stop()));
    await Promise.allSettled(requests);
    // No event is still being processed when the next reset empties the tables.
    await triedEvents(sql);
    vi.restoreAllMocks();
}, HOOK_MS);

afterAll(async () => {
    await operator.close();
    (await resetDatabase(owner))._unsafeUnwrap();
    await sql.end();
    await owner.end();
}, HOOK_MS);

function held<Release extends () => unknown>(release: Release): Release {
    releases.push(release);
    return release;
}

function sent<T>(request: Promise<T>): Promise<T> {
    requests.push(request);
    return request;
}

const balance = async () => (await getBalance(sql, DEMO_BUYER_ID))._unsafeUnwrap();

const runRows = () => sql /* sql */ `select trigger, finished_at, recovered_count from reconciliation_run order by id`;

test("a duplicate webhook at once is stored once and credited once", { timeout: TEST_MS }, async () => {
    const topup = await addTopup(sql);
    const event = eventOf(topup);
    // Lets the table be read, and keeps every insert waiting.
    const release = held(await holdLock(owner, (tx) => tx /* sql */ `lock table webhook_event in share mode`));

    const both = sent(Promise.all([postWebhook(sql, event), postWebhook(sql, event)]));
    await untilWaiting(owner, 2);
    await release();

    expect(await both).toEqual([RECEIVED, RECEIVED]);
    expect(await triedEvents(sql)).toMatchObject([
        { event_id: event.event_id, processing_state: "processed", attempts: 0 },
    ]);
    expect(await ledgerRows(sql)).toEqual([{ topup_id: topup.id, amount_cents: 5000, source: "webhook" }]);
    const received = logged("info", "webhook received") as { duplicate: boolean }[];
    expect(received.map(({ duplicate }) => duplicate).sort()).toEqual([false, true]);
});

test("the button and the timer at once make one run, which counts once", { timeout: TEST_MS }, async () => {
    const topup = await addTopup(sql);
    operator.pay(topup);
    const answer = held(operator.hold());
    const options = { database: sql, operatorUrl: operator.url, operatorTimeoutMs: OPERATOR_TIMEOUT_MS };
    const job = createReconciliationJob(options, INTERVAL_MS);
    jobs.push(job);
    const skipped = () => logged("info", "reconciliation run skipped").length > 0;

    job.setEnabled(true);
    // Until the first run of the job is due. The held answer is what makes the two overlap.
    await sleep(INTERVAL_MS);
    let button: Answer | undefined;
    const pressed = sent(
        postRun(sql, operator.url, OPERATOR_TIMEOUT_MS).then((response) => {
            button = response;
            return response;
        }),
    );
    await vi.waitFor(() => expect(button?.status === 409 || skipped(), "one of the two is refused").toBe(true), {
        timeout: 5_000,
        interval: 10,
    });
    const buttonRefused = button?.status === 409;
    job.setEnabled(false);
    answer();
    const response = await pressed;
    await job.stop();

    expect(response).toMatchObject(
        buttonRefused
            ? { status: 409, body: { error: "reconciliation_in_progress" } }
            : { status: 201, body: { recovered_count: 1 } },
    );
    expect(skipped()).toBe(!buttonRefused);
    const runs = await runRows();
    expect(runs).toMatchObject([{ trigger: buttonRefused ? "periodic" : "manual", recovered_count: 1 }]);
    expect(runs[0]!.finished_at).not.toBeNull();
    expect(await ledgerRows(sql)).toEqual([{ topup_id: topup.id, amount_cents: 5000, source: "reconciliation" }]);
    expect(await balance()).toBe(5000);
});

test.each([
    // What the webhook finds of the top-up shows which of the two had the row first.
    { first: "webhook", second: "reconciliation", webhookFinds: "operator_declined" },
    { first: "reconciliation", second: "webhook", webhookFinds: "topup_confirmed" },
] as const)(
    "a failed webhook against reconciliation, the $first first, ends confirmed and credited once",
    { timeout: TEST_MS },
    async ({ first, second, webhookFinds }) => {
        const topup = await addTopup(sql);
        operator.pay(topup);
        const event = eventOf(topup, { status: "failed" });
        const paths = {
            webhook: () => postWebhook(sql, event),
            reconciliation: () => postRun(sql, operator.url),
        };
        const release = held(await lockTopupRow(owner, topup.id));

        const earlier = sent(paths[first]());
        await untilWaiting(owner, 1);
        const later = sent(paths[second]());
        await untilWaiting(owner, 2);
        await release();

        const answers = await Promise.all([earlier, later]);
        const [webhook, run] = first === "webhook" ? answers : answers.reverse();
        const handled = await triedEvents(sql);
        expect(webhook).toEqual(RECEIVED);
        expect(run).toMatchObject({ status: 201, body: { recovered_count: 1 } });
        expect(handled).toMatchObject([{ processing_state: "processed", attempts: 0 }]);
        expect(await topupOf(sql, topup.id)).toMatchObject({ status: "confirmed", status_reason: null });
        expect(await ledgerRows(sql)).toEqual([{ topup_id: topup.id, amount_cents: 5000, source: "reconciliation" }]);
        await vi.waitFor(() =>
            expect(logged("warn", "webhook not credited")).toEqual([
                { event_id: event.event_id, topup_id: topup.id, reason: webhookFinds },
            ]),
        );
    },
);
