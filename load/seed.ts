// Creates the data of the scenarios: top-ups through the API, whose payments the operator reports
// by webhook, so each of them gets its ledger entry from the store.
import type { APIRequestContext } from "@playwright/test";
import { setScenario } from "../e2e/support.js";
import config from "./config.js";
import { pendingEvents, row, waitFor } from "./database.js";
import { createTally, createTopup, inParallel } from "./requests.js";

const PROGRESS_STEP = 10_000;

/** Creates and credits the top-ups, and returns the line of the report that says so. */
export async function seed(request: APIRequestContext): Promise<string> {
    const { topups, amountCents, concurrency } = config.seed;
    const tally = createTally();
    const startedAt = performance.now();
    const seconds = () => ((performance.now() - startedAt) / 1000).toFixed(1);

    await setScenario(request, "deliver");
    let created = 0;
    await inParallel(topups, concurrency, async (index) => {
        await createTopup(tally, amountCents, `load-seed-${index}`);
        created += 1;
        if (created % PROGRESS_STEP === 0) {
            process.stdout.write(`seeding: ${created} of ${topups} top-ups after ${seconds()} s\n`);
        }
    });
    await waitFor("The credit of every seeded top-up", config.timeouts.settleMs, async () => {
        const { open } = await row<{ open: number }>(/* sql */ `
            select count(*) as open from topup where status <> 'confirmed'
        `);
        return open === 0 && (await pendingEvents()) === 0;
    });

    return (
        `seeding: ${topups} top-ups created and credited through the API in ${seconds()} s, `
        + `${tally.serverErrors} 5xx, ${tally.unanswered} unanswered`
    );
}
