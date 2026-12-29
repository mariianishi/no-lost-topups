// A quiet period, then a burst of webhooks, which the load check signs and sends itself.
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { API, setScenario, type Topup } from "../../e2e/support.js";
import config from "../config.js";
import { pendingEvents, row, waitFor } from "../database.js";
import { formatLimit, formatMs, isWithin, p95 as p95Of } from "../report.js";
import { createTopup, inParallel, paced, send, signatureOf, type Tally } from "../requests.js";
import type { Scenario } from "../scenario.js";

const { quiet, burst, p95, drainMs } = config.webhooks;
const TOTAL = quiet.count + burst.count;

const TARGETS = {
    p95: { label: "webhook 2xx", target: `p95 ${formatLimit(p95)}, every one 2xx` },
    credited: { label: "credited exactly once", target: `${TOTAL} of ${TOTAL}` },
    drain: { label: "backlog drained", target: `${formatLimit(drainMs)} after the burst` },
};

/** The body of the event that the operator would send for the payment of the top-up. */
function eventOf({ id, amount_cents, operator_operation_id }: Topup): string {
    if (operator_operation_id === null) throw new Error(`The top-up ${id} has no payment`);
    return JSON.stringify({
        event_id: randomUUID(),
        payment: { id: operator_operation_id, reference: id, amount_cents, currency: "USD", status: "succeeded" },
    });
}

const postWebhook = (tally: Tally) => (body: string) =>
    send(tally, `${API}/webhooks`, {
        method: "POST",
        headers: { "content-type": "application/json", "operator-signature": signatureOf(body) },
        body,
    });

export const webhooks: Scenario = {
    title: `webhooks: ${quiet.count} at 1 per second, then ${burst.count} in 10 s`,
    targets: Object.values(TARGETS),
    measure: async ({ request, tally, record, noteCounts }) => {
        // Under drop the operator sends none of its own, so these top-ups stay pending.
        await setScenario(request, "drop");
        const topups = await inParallel(TOTAL, config.seed.concurrency, (index) =>
            createTopup(tally, config.seed.amountCents, `load-burst-${index}`),
        );
        await setScenario(request, "deliver");
        const events = topups.map(eventOf);
        await noteCounts();

        const post = postWebhook(tally);
        const quietSent = await paced(events.slice(0, quiet.count), quiet.intervalMs, post);
        // The burst starts when the last quiet second is over.
        await sleep(Math.max(quietSent.firstSentAt + quiet.count * quiet.intervalMs - performance.now(), 0));
        const burstSent = await paced(events.slice(quiet.count), burst.intervalMs, post);

        let answered = false;
        void burstSent.results.then(() => {
            answered = true;
        });
        const drained = await waitFor("The backlog", config.timeouts.settleMs, async () => {
            return answered && (await pendingEvents()) === 0;
        }).then(
            () => performance.now() - burstSent.lastSentAt,
            () => undefined,
        );

        const answers = [...(await quietSent.results), ...(await burstSent.results)];
        const samples = answers.map(({ ms }) => ms);
        const accepted = answers.filter(({ status }) => status !== undefined && status >= 200 && status < 300).length;
        const sendingSeconds = (burstSent.lastSentAt - burstSent.firstSentAt) / 1000;
        record(TARGETS.p95, {
            measured:
                `p95 ${formatMs(p95Of(samples))}, ${samples.length} samples, ${accepted} with 2xx, `
                + `the burst sent in ${sendingSeconds.toFixed(1)} s`,
            met: isWithin(p95Of(samples), p95) && accepted === TOTAL,
        });
        record(TARGETS.drain, {
            measured:
                drained === undefined
                    ? `events still pending after ${config.timeouts.settleMs / 1000} s`
                    : `${formatMs(drained)} after the last webhook`,
            met: isWithin(drained, drainMs),
        });

        const { credited, entries } = await row<{ credited: number; entries: number }>(/* sql */ `
            select count(distinct topup.id) as credited, count(*) as entries
            from topup join ledger_entry on ledger_entry.topup_id = topup.id
            where topup.idempotency_key like 'load-burst-%'
        `);
        record(TARGETS.credited, {
            measured: `${credited} of ${TOTAL} top-ups, with ${entries} ledger entries`,
            met: credited === TOTAL && entries === TOTAL,
        });
    },
};
