import { expect, test, type APIRequestContext } from "@playwright/test";
import { API, createTopup, eventsOf, OPERATOR, resetOperator, setScenario, storeRows } from "./support.js";

// The store API, the operator and the database of the Compose stack. The top-up, its credit and the
// runs stay in the demo database.

test.use({ baseURL: API });

test.beforeEach(async ({ request }) => {
    // With no payment of an earlier test left, a run can recover only the top-up of this one.
    await resetOperator(request);
    await setScenario(request, "drop");
});

test.afterEach(async ({ request }) => {
    await resetOperator(request);
});

const ledgerOf = (topupId: string) =>
    storeRows(/* sql */ `
        select amount_cents, source, reconciliation_run_id::text as run_id
        from ledger_entry where topup_id = '${topupId}'
    `);

async function startRun(request: APIRequestContext): Promise<Run> {
    const response = await request.post("/reconciliation/runs");
    expect(response.status()).toBe(201);
    return (await response.json()) as Run;
}

async function history(request: APIRequestContext): Promise<History> {
    const response = await request.get("/history");
    expect(response.status()).toBe(200);
    return (await response.json()) as History;
}

test("a run recovers a top-up whose webhook was dropped, and a late webhook adds nothing", async ({ request }) => {
    const { topup } = await createTopup(request);
    expect(topup.status).toBe("pending");
    const before = await history(request);

    const run = await startRun(request);

    const someText: unknown = expect.any(String);
    expect(run).toEqual({
        id: someText,
        trigger: "manual",
        started_at: someText,
        finished_at: someText,
        recovered_count: 1,
        recovered: [{ topup_id: topup.id, amount_cents: 5000 }],
    });
    const after = await history(request);
    expect(after.operations.find(({ id }) => id === topup.id)).toMatchObject({
        status: "confirmed",
        recovered: true,
    });
    expect(after.balance_cents).toBe(before.balance_cents + 5000);
    const listed = await request.get("/reconciliation/runs");
    expect(listed.status()).toBe(200);
    expect(((await listed.json()) as { runs: Run[] }).runs[0]).toEqual(run);

    const resent = await request.post(`${OPERATOR}/test/payments/${topup.operator_operation_id}/webhook`);
    expect(resent.status()).toBe(202);
    const { event_id } = (await resent.json()) as { event_id: string };
    await expect.poll(() => eventsOf(event_id), { timeout: 10_000 }).toEqual([{ processing_state: "processed" }]);

    expect((await history(request)).balance_cents).toBe(after.balance_cents);
    expect(await ledgerOf(topup.id)).toEqual([{ amount_cents: 5000, source: "reconciliation", run_id: run.id }]);
    expect((await startRun(request)).recovered_count).toBe(0);
});

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

interface Run {
    id: string;
    trigger: string;
    started_at: string;
    finished_at: string | null;
    recovered_count: number;
    recovered: { topup_id: string; amount_cents: number }[];
}

interface History {
    balance_cents: number;
    operations: { id: string; status: string; recovered: boolean }[];
}
