// What the end-to-end tests share: the addresses of the Compose stack, and calls that more than one
// of them makes.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { expect, type APIRequestContext } from "@playwright/test";

export const API = "http://127.0.0.1:3000";
export const OPERATOR = "http://127.0.0.1:3001";

export async function setScenario(request: APIRequestContext, scenario: "deliver" | "drop" | "fail"): Promise<void> {
    expect((await request.put(`${OPERATOR}/scenario`, { data: { scenario } })).status()).toBe(200);
}

/**
 * Switches the periodic reconciliation of the store. It is off while the end-to-end tests run, so no
 * run changes what a test made, see global-setup.ts.
 */
export async function setSchedule(request: APIRequestContext, enabled: boolean): Promise<void> {
    expect((await request.put(`${API}/reconciliation/schedule`, { data: { enabled } })).status()).toBe(200);
}

/** Cancels what is still waiting to be sent, removes the payments, and restores deliver. */
export async function resetOperator(request: APIRequestContext): Promise<void> {
    expect((await request.post(`${OPERATOR}/reset`)).status()).toBe(204);
}

export async function paymentsOf(request: APIRequestContext, reference: string): Promise<Payment[]> {
    const response = await request.get(`${OPERATOR}/payments?reference=${reference}`);
    expect(response.status()).toBe(200);
    return ((await response.json()) as { payments: Payment[] }).payments;
}

/** A new top-up of 5000 cents, on a request whose base URL is the store API, with what was sent. */
export async function createTopup(request: APIRequestContext): Promise<{ data: TopupRequest; topup: Topup }> {
    const data = { amount_cents: 5000, idempotency_key: randomUUID() };
    const response = await request.post("/topups", { data });
    expect(response.status()).toBe(201);
    return { data, topup: (await response.json()) as Topup };
}

/** The processing state of the saved webhook event, if the store has saved it. */
export function eventsOf(eventId: string): Promise<unknown[]> {
    return storeRows(/* sql */ `select processing_state from webhook_event where event_id = '${eventId}'`);
}

/** The balance of the demo buyer, as their ledger entries sum up in the demo database. */
export async function balance(): Promise<number> {
    const [row] = await storeRows(/* sql */ `
        select coalesce(sum(amount_cents), 0) as balance from ledger_entry where buyer_id = 1
    `);
    return (row as { balance: number }).balance;
}

/** Orders the item with a new key, on a request whose base URL is the store API. */
export async function order(request: APIRequestContext, catalogItemId: string): Promise<Order> {
    const data = { catalog_item_id: catalogItemId, idempotency_key: randomUUID() };
    const response = await request.post("/orders", { data });
    expect(response.status()).toBe(201);
    return (await response.json()) as Order;
}

/**
 * Buys while the balance covers headphones, and then tops up what is missing to the amount, on a
 * request whose base URL is the store API. The operator has to deliver its webhooks.
 */
export async function makeBalance(request: APIRequestContext, amountCents: number): Promise<void> {
    let current = await balance();
    while (current >= 8000) {
        expect((await order(request, "headphones")).status).toBe("paid");
        current = await balance();
    }
    const data = { amount_cents: amountCents - current, idempotency_key: randomUUID() };
    expect((await request.post("/topups", { data })).status()).toBe(201);
    await expect.poll(balance, { timeout: 15_000 }).toBe(amountCents);
}

/** The rows of a query on the demo database, read as agent_readonly. */
export async function storeRows(select: string): Promise<unknown[]> {
    const query = /* sql */ `select coalesce(jsonb_agg(found), '[]') from (${select}) as found`;
    const { stdout } = await promisify(execFile)("./scripts/db-query.sh", ["store", query]);
    // The third line, under the name of the column and its underline.
    return JSON.parse(stdout.split("\n")[2]!) as unknown[];
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface Order {
    id: string;
    status: string;
    created_at: string;
}

export interface Payment {
    id: string;
    reference: string;
    amount_cents: number;
}

export interface TopupRequest {
    amount_cents: number;
    idempotency_key: string;
}

export interface Topup {
    id: string;
    amount_cents: number;
    status: string;
    status_reason: string | null;
    operator_operation_id: string | null;
    created_at: string;
}
