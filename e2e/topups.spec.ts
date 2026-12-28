import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { API, paymentsOf, resetOperator, setScenario, type Topup } from "./support.js";

// The store API and the operator of the Compose stack. The top-ups stay in the demo database.

test.use({ baseURL: API });

// Without a webhook, which would confirm the top-up while the test still expects it pending.
test.beforeEach(async ({ request }) => {
    await setScenario(request, "drop");
});

test.afterEach(async ({ request }) => {
    await resetOperator(request);
});

test("POST /topups makes a pending top-up with one operator payment, once per key", async ({ request }) => {
    const data = { amount_cents: 5000, idempotency_key: randomUUID() };

    const created = await request.post("/topups", { data });

    expect(created.status()).toBe(201);
    const topup = (await created.json()) as Topup;
    const aString: unknown = expect.any(String);
    expect(topup).toEqual({
        id: aString,
        amount_cents: 5000,
        status: "pending",
        status_reason: null,
        operator_operation_id: aString,
        created_at: aString,
    });
    const payment = { id: topup.operator_operation_id, reference: topup.id, amount_cents: 5000 };
    expect(await paymentsOf(request, topup.id)).toEqual([expect.objectContaining(payment)]);

    const repeated = await request.post("/topups", { data });

    expect(repeated.status()).toBe(200);
    expect(await repeated.json()).toEqual(topup);
    expect(await paymentsOf(request, topup.id)).toEqual([expect.objectContaining(payment)]);

    const conflict = await request.post("/topups", { data: { ...data, amount_cents: 6000 } });

    expect(conflict.status()).toBe(409);
    expect(await conflict.json()).toEqual({ error: "idempotency_key_conflict" });
});
