import { logger } from "@no-lost-topups/shared/logger";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "../../app.js";
import type { Database } from "../../db/connection.js";
import { resetDatabase } from "../../db/reset.js";
import { connectAsApp, connectAsOwner } from "../../db/test-support/test-database.js";
import { addTopup, logged, SETTINGS, silenceLogger, topupOf } from "../../webhooks/test-support/webhook-fixtures.js";
import { createReconciliationJob, type ReconciliationJob } from "../job.js";

// The app runs as store_app. The owner empties the tables, and reads what the runs left.
let sql: Database;
let owner: Database;

// An operator of this file's own, never the one of the stack.
let payments: Payment[];
let requests: number;
/** Runs before the answer to a request for payments. A number is the status to fail with. */
let before: () => number | undefined | Promise<number | undefined>;
let operatorUrl: string;

/** The jobs and the waiting answers of a test, which are ended after it. */
let jobs: ReconciliationJob[];
let releases: (() => void)[];

async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const reference = new URL(request.url!, "http://operator").searchParams.get("reference");
    requests += 1;
    const status = (await before()) ?? 200;
    const found = payments.filter((payment) => reference === null || payment.reference === reference);
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify({ payments: found, next_cursor: null }));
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
    requests = 0;
    before = () => undefined;
    jobs = [];
    releases = [];
    silenceLogger();
});

afterEach(async () => {
    for (const release of releases) release();
    await Promise.all(jobs.map((job) => job.stop()));
    vi.restoreAllMocks();
});

afterAll(async () => {
    operator.closeAllConnections();
    await new Promise((resolve) => operator.close(resolve));
    (await resetDatabase(owner))._unsafeUnwrap();
    await sql.end();
    await owner.end();
});

/** A pending top-up whose payment succeeded at the operator, and whose webhook never came. */
async function addPaidTopup(): Promise<{ id: string }> {
    const topup = await addTopup(sql);
    payments.push({
        id: `payment-of-${topup.id}`,
        reference: topup.id,
        amount_cents: 5000,
        currency: "USD",
        status: "succeeded",
        created_at: new Date().toISOString(),
    });
    return topup;
}

/** Keeps every answer of the operator waiting until the release. */
function blockOperator() {
    const asked = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    before = async () => {
        asked.resolve();
        await released.promise;
        return undefined;
    };
    releases.push(released.resolve);
    return { asked: asked.promise, release: released.resolve };
}

/** A job that is switched off. */
function jobOf(intervalMs: number): ReconciliationJob {
    const job = createReconciliationJob({ database: sql, operatorUrl }, intervalMs);
    jobs.push(job);
    return job;
}

function startJob(intervalMs: number): ReconciliationJob {
    const job = jobOf(intervalMs);
    job.setEnabled(true);
    return job;
}

async function send(path: string, job: ReconciliationJob | undefined, init: RequestInit = {}) {
    const app = createApp({
        database: sql,
        operatorUrl,
        webhook: SETTINGS,
        ...(job && { reconciliationJob: job }),
    });
    const response = await app.request(path, init);
    return { status: response.status, body: await response.json() };
}

const readSchedule = (job?: ReconciliationJob) => send("/reconciliation/schedule", job);

const putSchedule = (job: ReconciliationJob, body: string) =>
    send("/reconciliation/schedule", job, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body,
    });

const switchTo = (job: ReconciliationJob, enabled: boolean) => putSchedule(job, JSON.stringify({ enabled }));

const schedule = (enabled: boolean, intervalMs: number) => ({
    status: 200,
    body: { enabled, interval_ms: intervalMs },
});

const runRows = () => owner<RunRow[]> /* sql */ `
    select id, trigger, started_at, finished_at, recovered_count from reconciliation_run order by id
  `;

const finishedRuns = async () => (await runRows()).filter((run) => run.finished_at !== null);

const entries = () => owner /* sql */ `
    select topup_id, amount_cents, source, reconciliation_run_id from ledger_entry order by id
  `;

const reconciled = (topup: { id: string }, runId: string) => ({
    topup_id: topup.id,
    amount_cents: 5000,
    source: "reconciliation",
    reconciliation_run_id: runId,
});

/** Waits until the check passes. */
const until = (check: () => unknown) => vi.waitFor(check, { timeout: 5_000, interval: 20 });

describe("the schedule endpoints", () => {
    test("the app starts no job of its own", async () => {
        expect(await readSchedule()).toEqual(schedule(false, 30_000));
    });

    test("PUT switches the job, GET says what it is, and each switch is logged", async () => {
        const job = jobOf(60_000);

        expect(await readSchedule(job)).toEqual(schedule(false, 60_000));
        expect(await switchTo(job, true)).toEqual(schedule(true, 60_000));
        expect(await readSchedule(job)).toEqual(schedule(true, 60_000));
        expect(await switchTo(job, false)).toEqual(schedule(false, 60_000));
        expect(await readSchedule(job)).toEqual(schedule(false, 60_000));
        expect(logged("info", "reconciliation schedule set")).toEqual([
            { enabled: true, interval_ms: 60_000 },
            { enabled: false, interval_ms: 60_000 },
        ]);
    });

    test.each(["{}", '{"enabled":"false"}', "off", '{"enabled":false,"interval_ms":5}'])(
        "PUT of %s gets 400, and changes nothing",
        async (body) => {
            const job = startJob(60_000);

            const response = await putSchedule(job, body);

            expect(response).toEqual({ status: 400, body: { error: "invalid_request" } });
            expect(await readSchedule(job)).toEqual(schedule(true, 60_000));
        },
    );
});

describe("the periodic job", () => {
    test("a started job waits an interval, and recovers a top-up after the operator failed", async () => {
        const topup = await addPaidTopup();
        before = () => 500;

        const job = startJob(1_000);

        expect(await readSchedule(job)).toEqual(schedule(true, 1_000));
        await sleep(500);
        expect(await runRows()).toEqual([]);
        await until(() => {
            expect(logged("error", "reconciliation run failed")).not.toEqual([]);
        });
        expect(await runRows()).toMatchObject([{ trigger: "periodic", finished_at: null }]);
        before = () => undefined;

        await until(async () => {
            expect(await finishedRuns()).toHaveLength(1);
        });

        const [, recovering] = await runRows();
        expect(recovering).toMatchObject({ trigger: "periodic", recovered_count: 1 });
        expect(await entries()).toEqual([reconciled(topup, recovering!.id)]);
        expect(await topupOf(owner, topup.id)).toMatchObject({ status: "confirmed" });
    });

    test("a tick during a manual run is skipped, and a periodic run follows its end", async () => {
        await addPaidTopup();
        const gate = blockOperator();
        const manual = send("/reconciliation/runs", undefined, { method: "POST" });
        await gate.asked;

        startJob(200);

        await until(() => {
            expect(logged("info", "reconciliation run skipped").length).toBeGreaterThanOrEqual(3);
        });
        expect(logged("info", "reconciliation run skipped")[0]).toEqual({
            trigger: "periodic",
            reason: "reconciliation_in_progress",
        });
        expect(await runRows()).toMatchObject([{ trigger: "manual", finished_at: null }]);
        gate.release();
        expect((await manual).status).toBe(201);
        await until(async () => {
            expect((await finishedRuns()).map((run) => run.trigger)).toContain("periodic");
        });
    });

    test("switching off does not wait for the running run, which finishes, and no other follows", async () => {
        const topup = await addPaidTopup();
        const gate = blockOperator();
        const job = startJob(200);
        await gate.asked;

        await sleep(600);
        expect(await runRows()).toMatchObject([{ trigger: "periodic", finished_at: null }]);
        expect(requests).toBe(1);
        expect(logged("info", "reconciliation run skipped")).toEqual([]);

        expect(await switchTo(job, false)).toEqual(schedule(false, 200));
        expect(await finishedRuns()).toEqual([]);
        gate.release();
        await until(async () => {
            expect(await finishedRuns()).toHaveLength(1);
        });

        const [run] = await runRows();
        expect(run).toMatchObject({ recovered_count: 1 });
        expect(await entries()).toEqual([reconciled(topup, run!.id)]);
        await sleep(600);
        expect(await runRows()).toHaveLength(1);
    });

    test("switching off and on during a run leaves one timer", async () => {
        await addPaidTopup();
        const gate = blockOperator();
        const job = startJob(200);
        await gate.asked;

        await switchTo(job, false);
        await switchTo(job, true);
        // So a second timer, if one was set here, would fire out of step with the right one.
        await sleep(100);
        gate.release();
        await until(async () => {
            expect((await finishedRuns()).length).toBeGreaterThanOrEqual(5);
        });
        await job.stop();

        const runs = await runRows();
        for (const [index, run] of runs.slice(1).entries()) {
            expect(run.started_at.getTime() - runs[index]!.finished_at!.getTime()).toBeGreaterThanOrEqual(200);
        }
        expect(logged("info", "reconciliation run skipped")).toEqual([]);
    });

    test("switching on while on does not postpone the next run", async () => {
        const job = startJob(300);

        await vi.waitFor(
            async () => {
                await switchTo(job, true);
                expect(await runRows()).not.toEqual([]);
            },
            { timeout: 3_000, interval: 50 },
        );
    });

    test("after a switch from off to on, the first run comes one interval later", async () => {
        const job = startJob(500);
        await switchTo(job, false);
        // Past the time that the cancelled run was due.
        await sleep(700);
        expect(await runRows()).toEqual([]);
        // The clock of the database, which also sets the start of a run.
        const [switched] = await owner<{ at: Date }[]> /* sql */ `select now() as at`;

        await switchTo(job, true);

        await until(async () => {
            expect(await runRows()).not.toEqual([]);
        });
        const [first] = await runRows();
        expect(first!.started_at.getTime() - switched!.at.getTime()).toBeGreaterThanOrEqual(500);
    });

    test("an unexpected throw is logged, and the job goes on", async () => {
        // The first info line of the job is the one of its first finished run.
        vi.spyOn(logger, "info").mockImplementationOnce(() => {
            throw new Error("test_throw");
        });

        startJob(100);

        await until(async () => {
            expect((await finishedRuns()).length).toBeGreaterThanOrEqual(2);
        });
        expect(logged("error", "reconciliation job failed")).toEqual([{ reason: "test_throw" }]);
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

interface RunRow {
    id: string;
    trigger: string;
    started_at: Date;
    finished_at: Date | null;
    recovered_count: number;
}
