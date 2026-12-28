import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { API, balance, order, resetOperator, setScenario, type Order, type Topup } from "./support.js";

// The store API, the operator and the database of the Compose stack. The orders, top-ups and ledger
// entries stay in the demo database.

test.use({ baseURL: API });

test.afterEach(async ({ request }) => {
    await resetOperator(request);
});

/** Creates a top-up under the scenario, and waits for the status that the scenario leads to. */
async function topUp(
    request: APIRequestContext,
    scenario: "deliver" | "drop" | "fail",
    amountCents: number,
    status: "confirmed" | "pending" | "failed",
): Promise<Topup> {
    await setScenario(request, scenario);
    const data = { amount_cents: amountCents, idempotency_key: randomUUID() };
    const response = await request.post("/topups", { data });
    expect(response.status()).toBe(201);
    const created = (await response.json()) as Topup;
    // A repeat of the key answers with the status that the top-up has now.
    await expect
        .poll(async () => ((await (await request.post("/topups", { data })).json()) as Topup).status, {
            timeout: 15_000,
        })
        .toBe(status);
    return created;
}

/** Buys headphones until the balance does not cover them, and returns the rejected order. */
async function buyUntilRejected(request: APIRequestContext): Promise<Order> {
    let bought = await order(request, "headphones");
    while (bought.status === "paid") bought = await order(request, "headphones");
    expect(bought.status).toBe("rejected");
    return bought;
}

test("GET /history lists the balance and each top-up and order, newest first", async ({ request }) => {
    const rejected = await buyUntilRejected(request);
    const confirmed = await topUp(request, "deliver", 8000, "confirmed");
    const paid = await order(request, "headphones");
    expect(paid.status).toBe("paid");
    const pending = await topUp(request, "drop", 1500, "pending");
    const failed = await topUp(request, "fail", 1200, "failed");

    const response = await request.get("/history");

    expect(response.status()).toBe(200);
    const history = (await response.json()) as { balance_cents: number; operations: unknown[] };
    expect(history.balance_cents).toBe(await balance());

    const topupRow = ({ id, amount_cents, created_at }: Topup, status: string, reason: string | null) => ({
        id,
        type: "topup",
        item_name: null,
        amount_cents,
        status,
        reason,
        balance_effect_cents: status === "confirmed" ? amount_cents : 0,
        recovered: false,
        created_at,
    });
    const orderRow = ({ id, status, created_at }: Order) => ({
        id,
        type: "order",
        item_name: "Headphones",
        amount_cents: 8000,
        status,
        reason: null,
        balance_effect_cents: status === "paid" ? -8000 : 0,
        recovered: false,
        created_at,
    });
    expect(history.operations.slice(0, 5)).toEqual([
        topupRow(failed, "failed", "operator_declined"),
        topupRow(pending, "pending", null),
        orderRow(paid),
        topupRow(confirmed, "confirmed", null),
        orderRow(rejected),
    ]);
});
