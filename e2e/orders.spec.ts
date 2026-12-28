import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { API, resetOperator, setScenario, storeRows } from "./support.js";

// The store API, the operator and the database of the Compose stack. The orders, top-ups and ledger
// entries stay in the demo database.

test.use({ baseURL: API });

test.beforeEach(async ({ request }) => {
    await setScenario(request, "deliver");
});

test.afterEach(async ({ request }) => {
    await resetOperator(request);
});

/** The balance of the demo buyer, which no endpoint returns. */
async function balance(): Promise<number> {
    const [row] = await storeRows(/* sql */ `
        select coalesce(sum(amount_cents), 0) as balance from ledger_entry where buyer_id = 1
    `);
    return (row as { balance: number }).balance;
}

async function order(request: APIRequestContext, catalogItemId: string): Promise<Order> {
    const data = { catalog_item_id: catalogItemId, idempotency_key: randomUUID() };
    const response = await request.post("/orders", { data });
    expect(response.status()).toBe(201);
    return (await response.json()) as Order;
}

/** Buys while the balance covers headphones, and then tops up what is missing to the amount. */
async function makeBalance(request: APIRequestContext, amountCents: number): Promise<void> {
    let current = await balance();
    while (current >= 8000) {
        expect((await order(request, "headphones")).status).toBe("paid");
        current = await balance();
    }
    const data = { amount_cents: amountCents - current, idempotency_key: randomUUID() };
    expect((await request.post("/topups", { data })).status()).toBe(201);
    await expect.poll(balance, { timeout: 15_000 }).toBe(amountCents);
}

test("of two $80 orders at once on a $100 balance one is paid and one rejected", async ({ request }) => {
    await makeBalance(request, 10_000);

    const orders = await Promise.all([order(request, "headphones"), order(request, "keyboard")]);

    const aString: unknown = expect.any(String);
    const saved = (catalog_item_id: string) => ({
        id: aString,
        catalog_item_id,
        amount_cents: 8000,
        status: aString,
        created_at: aString,
    });
    expect(orders).toEqual([saved("headphones"), saved("keyboard")]);
    expect(orders.map(({ status }) => status).sort()).toEqual(["paid", "rejected"]);
    const paid = orders.find(({ status }) => status === "paid")!;
    const entries = await storeRows(/* sql */ `
        select order_id, amount_cents from ledger_entry
        where order_id in ('${orders[0].id}', '${orders[1].id}')
    `);
    expect(entries).toEqual([{ order_id: paid.id, amount_cents: -8000 }]);
    expect(await balance()).toBe(2000);
});

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

interface Order {
    id: string;
    status: string;
}
