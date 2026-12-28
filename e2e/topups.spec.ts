import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";

// The store API and the operator of the Compose stack. The top-ups stay in the demo database.

const OPERATOR = "http://127.0.0.1:3001";

test.use({ baseURL: "http://127.0.0.1:3000" });

// Removes the payments made here, and cancels the webhooks that are still being retried.
test.afterEach(async ({ request }) => {
    expect((await request.post(`${OPERATOR}/reset`)).status()).toBe(204);
});

async function paymentsOf(request: APIRequestContext, reference: string) {
    const response = await request.get(`${OPERATOR}/payments?reference=${reference}`);
    expect(response.status()).toBe(200);
    const { payments } = (await response.json()) as {
        payments: { id: string; reference: string; amount_cents: number }[];
    };
    return payments;
}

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

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

interface Topup {
    id: string;
    amount_cents: number;
    status: string;
    status_reason: string | null;
    operator_operation_id: string | null;
    created_at: string;
}
