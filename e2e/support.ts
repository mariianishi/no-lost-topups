// What the end-to-end tests share: the addresses of the Compose stack, and calls that more than one
// of them makes.
import { expect, type APIRequestContext } from "@playwright/test";

export const API = "http://127.0.0.1:3000";
export const OPERATOR = "http://127.0.0.1:3001";

export async function setScenario(request: APIRequestContext, scenario: "deliver" | "drop"): Promise<void> {
    expect((await request.put(`${OPERATOR}/scenario`, { data: { scenario } })).status()).toBe(200);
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

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface Payment {
    id: string;
    reference: string;
    amount_cents: number;
}

export interface Topup {
    id: string;
    amount_cents: number;
    status: string;
    status_reason: string | null;
    operator_operation_id: string | null;
    created_at: string;
}
