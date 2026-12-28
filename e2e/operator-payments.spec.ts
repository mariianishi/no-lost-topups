import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test.use({ baseURL: "http://127.0.0.1:3001" });

// Another scenario, set by hand or by an earlier test, would change what a new payment is.
test.beforeEach(async ({ request }) => {
    expect((await request.put("/scenario", { data: { scenario: "deliver" } })).status()).toBe(200);
});

test("one top-up reference makes one payment, which the reset removes", async ({ request }) => {
    const reference = randomUUID();
    const data = { reference, amount_cents: 5000 };

    const created = await request.post("/payments", { data });
    expect(created.status()).toBe(201);
    const payment = (await created.json()) as { id: string; created_at: string };
    expect(payment).toEqual({
        id: expect.any(String),
        reference,
        amount_cents: 5000,
        currency: "USD",
        status: "succeeded",
        created_at: expect.any(String),
    });
    // ISO 8601 in UTC, which is the form that toISOString writes.
    expect(new Date(payment.created_at).toISOString()).toBe(payment.created_at);

    const repeated = await request.post("/payments", { data });
    expect(repeated.status()).toBe(200);
    expect(await repeated.json()).toEqual(payment);

    const fetched = await request.get(`/payments/${payment.id}`);
    expect(fetched.status()).toBe(200);
    expect(await fetched.json()).toEqual(payment);

    const listed = await request.get("/payments", { params: { reference } });
    expect(listed.status()).toBe(200);
    expect(await listed.json()).toEqual({ payments: [payment], next_cursor: null });

    const reset = await request.post("/reset");
    expect(reset.status()).toBe(204);
    expect((await request.get(`/payments/${payment.id}`)).status()).toBe(404);
    expect(await (await request.get("/payments")).json()).toEqual({
        payments: [],
        next_cursor: null,
    });
});
