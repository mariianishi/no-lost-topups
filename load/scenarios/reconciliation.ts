// One reconciliation run that has many top-ups to recover, while the buyer keeps paying.
import { setTimeout as sleep } from "node:timers/promises";
import { API, setScenario } from "../../e2e/support.js";
import config from "../config.js";
import { indexScans, row, waitFor } from "../database.js";
import { formatLimit, formatMs, isWithin, p95, type Reading } from "../report.js";
import { createTopup, inParallel, send, type Answer, type Tally } from "../requests.js";
import type { Scenario } from "../scenario.js";
import { orderStatus, sendOrder } from "./pay.js";

const { pending, runMs, duringFactor, duringMs, idleSamples, fundsCents, index } = config.reconciliation;

const TARGETS = {
    run: { label: "one run", target: `${formatLimit(runMs)}, all ${pending} recovered` },
    index: { label: `uses ${index}`, target: "scanned by the run" },
    payment: {
        label: "payment during the run",
        target: `p95 < ${duringFactor} x idle p95 or ${formatLimit(duringMs)}`,
    },
};

/**
 * The payments during the run against the idle ones. Their p95 is met under either limit, and only
 * when every payment of both was paid.
 */
export function duringRunReading(idle: readonly Answer[], during: readonly Answer[]): Reading {
    const idleP95 = p95(idle.map(({ ms }) => ms));
    const duringP95 = p95(during.map(({ ms }) => ms));
    const all = [...idle, ...during];
    const paidCount = all.filter((answer) => orderStatus(answer) === "paid").length;
    return {
        measured:
            `during p95 ${formatMs(duringP95)}, ${during.length} samples, `
            + `idle p95 ${formatMs(idleP95)}, ${idle.length} samples, `
            + `${paidCount} of ${all.length} paid`,
        // An idle payment with no answer would make any other fast.
        met:
            idleP95 !== undefined
            && Number.isFinite(idleP95)
            && paidCount === all.length
            && (isWithin(duringP95, { under: duringFactor * idleP95 }) || isWithin(duringP95, duringMs)),
    };
}

const postRun = (tally: Tally) => send(tally, `${API}/reconciliation/runs`, { method: "POST" }, config.timeouts.runMs);

/**
 * The first run asks about every payment of the operator. It is not measured, so the measured one
 * asks only about the payments made since.
 */
async function runBefore(tally: Tally): Promise<void> {
    await waitFor("The run before the measured one", config.timeouts.runMs, async () => {
        const { status } = await postRun(tally);
        // A periodic run from before the switch may still be running.
        if (status === 409) return false;
        if (status !== 201) throw new Error(`The run before the measured one answered ${status ?? "nothing"}`);
        return true;
    });
}

/** How many top-ups the run of a 201 answer recovered. */
function recoveredBy({ status, body }: Answer): number | undefined {
    return status === 201 ? (JSON.parse(body) as { recovered_count: number }).recovered_count : undefined;
}

export const reconciliation: Scenario = {
    title: `reconciliation: one run with ${pending} pending top-ups`,
    targets: Object.values(TARGETS),
    measure: async ({ request, tally, record, noteCounts }) => {
        await setScenario(request, "deliver");
        await createTopup(tally, fundsCents, "load-funds");
        await waitFor("The credit of the funds of the payments", config.timeouts.settleMs, async () => {
            const { status } = await row<{ status: string }>(/* sql */ `
                select status from topup where idempotency_key = 'load-funds'
            `);
            return status === "confirmed";
        });
        await runBefore(tally);
        const ranBeforeAt = performance.now();

        // Their webhooks are dropped, and the operator has them as succeeded.
        await setScenario(request, "drop");
        await inParallel(pending, config.seed.concurrency, (topup) =>
            createTopup(tally, config.seed.amountCents, `load-reconcile-${topup}`),
        );
        await setScenario(request, "deliver");
        await noteCounts();

        const idle: Answer[] = [];
        for (let sample = 0; sample < idleSamples; sample += 1) idle.push(await sendOrder(tally));
        // The statistics of the run before must be counted by now, or they would count for this one.
        await sleep(Math.max(ranBeforeAt + config.timeouts.statisticsMs - performance.now(), 0));
        const scansBefore = await indexScans(index);

        let finished = false;
        const running = postRun(tally).finally(() => {
            finished = true;
        });
        const during: Answer[] = [];
        do during.push(await sendOrder(tally));
        while (!finished);
        const run = await running;

        const recovered = recoveredBy(run);
        record(TARGETS.run, {
            measured:
                recovered === undefined
                    ? `the run answered ${run.status ?? "nothing"}`
                    : `${formatMs(run.ms)}, ${recovered} of ${pending} recovered`,
            met: recovered === pending && isWithin(run.ms, runMs),
        });

        let scansAfter = scansBefore;
        await waitFor("The scan of the index", config.timeouts.statisticsMs, async () => {
            scansAfter = await indexScans(index);
            return scansAfter > scansBefore;
        }).catch(() => undefined);
        record(TARGETS.index, {
            measured: `${scansBefore} scans before the run, ${scansAfter} after`,
            met: scansAfter > scansBefore,
        });

        record(TARGETS.payment, duringRunReading(idle, during));
    },
};
