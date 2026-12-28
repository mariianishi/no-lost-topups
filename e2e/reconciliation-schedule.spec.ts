import { setTimeout as sleep } from "node:timers/promises";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { API, createTopup, resetOperator, setScenario, setSchedule } from "./support.js";

// The periodic reconciliation of the Compose stack, which the other tests keep switched off. The
// top-up, its credit and the runs stay in the demo database.

// What the stack uses when RECONCILIATION_INTERVAL_MS is not set.
const INTERVAL_MS = 30_000;

test.use({ baseURL: API });

test.beforeEach(async ({ request }) => {
    await resetOperator(request);
    await setScenario(request, "drop");
});

// Two hooks, so each runs also when the other fails.
test.afterEach(async ({ request }) => {
    await setSchedule(request, false);
});

test.afterEach(async ({ request }) => {
    await resetOperator(request);
});

async function get<T>(request: APIRequestContext, path: string): Promise<T> {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    return (await response.json()) as T;
}

const runs = async (request: APIRequestContext) => (await get<{ runs: Run[] }>(request, "/reconciliation/runs")).runs;
const history = (request: APIRequestContext) => get<History>(request, "/history");

async function switchTo(request: APIRequestContext, enabled: boolean): Promise<void> {
    const response = await request.put("/reconciliation/schedule", { data: { enabled } });
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ enabled, interval_ms: INTERVAL_MS });
}

test("a dropped top-up stays pending while the job is off, and is recovered once it is on", async ({ request }) => {
    // One interval with the job off, and up to one with it on.
    test.setTimeout(3 * INTERVAL_MS);
    await switchTo(request, false);
    expect(await get(request, "/reconciliation/schedule")).toEqual({ enabled: false, interval_ms: INTERVAL_MS });
    const newestRun = (await runs(request))[0]?.id;
    const { topup } = await createTopup(request);
    expect(topup.status).toBe("pending");
    const stateOfTopup = async () => (await history(request)).operations.find(({ id }) => id === topup.id);

    await sleep(INTERVAL_MS + 5_000);

    expect((await runs(request))[0]?.id).toBe(newestRun);
    expect(await stateOfTopup()).toMatchObject({ status: "pending", recovered: false });
    const { balance_cents } = await history(request);

    // No POST from here on: only the job can recover the top-up.
    await switchTo(request, true);

    const recovering = async () =>
        (await runs(request)).find((run) => run.recovered.some(({ topup_id }) => topup_id === topup.id));
    await expect
        .poll(async () => (await recovering())?.finished_at, { timeout: INTERVAL_MS + 10_000, intervals: [1_000] })
        .toEqual(expect.any(String));
    expect(await recovering()).toMatchObject({
        trigger: "periodic",
        recovered: [{ topup_id: topup.id, amount_cents: 5000 }],
    });
    expect(await stateOfTopup()).toMatchObject({ status: "confirmed", recovered: true });
    expect((await history(request)).balance_cents).toBe(balance_cents + 5000);
});

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

interface Run {
    id: string;
    trigger: string;
    finished_at: string | null;
    recovered: { topup_id: string; amount_cents: number }[];
}

interface History {
    balance_cents: number;
    operations: { id: string; status: string; recovered: boolean }[];
}
