// For tests only. The build leaves this directory out.
import { createApp, type AppOptions } from "../app.js";
import type { Database } from "../db/connection.js";
import { NOW, SETTINGS, signatureOf } from "../webhooks/test-support/webhook-fixtures.js";

/** The answer of the store to a webhook that it takes. */
export const RECEIVED = { status: 200, body: { received: true } };

async function send(options: AppOptions, path: string, init: RequestInit): Promise<Answer> {
    const response = await createApp(options).request(path, { method: "POST", ...init });
    return { status: response.status, body: await response.json() };
}

/** Sends the event, signed as the operator signs it, to a store on the fixed clock of the tests. */
export function postWebhook(database: Database, event: unknown): Promise<Answer> {
    const body = JSON.stringify(event);
    // A webhook calls no operator.
    const options = { database, operatorUrl: "http://127.0.0.1:1", webhook: SETTINGS, now: () => NOW };
    return send(options, "/webhooks", { headers: { "operator-signature": signatureOf(body) }, body });
}

/** Asks for a reconciliation run, of a store on the real clock. */
export function postRun(database: Database, operatorUrl: string, operatorTimeoutMs?: number): Promise<Answer> {
    const options = { database, operatorUrl, webhook: SETTINGS, ...(operatorTimeoutMs && { operatorTimeoutMs }) };
    return send(options, "/reconciliation/runs", {});
}

/** Asks for a top-up, whose payment the store creates at the operator. */
export function postTopup(database: Database, operatorUrl: string, topup: unknown): Promise<Answer> {
    const options = { database, operatorUrl, webhook: SETTINGS };
    return send(options, "/topups", { body: JSON.stringify(topup) });
}

/** Asks to pay for an item from the balance. */
export function postOrder(database: Database, order: unknown): Promise<Answer> {
    // An order calls no operator.
    const options = { database, operatorUrl: "http://127.0.0.1:1", webhook: SETTINGS };
    return send(options, "/orders", { body: JSON.stringify(order) });
}

/** Reads the first page of the history. */
export function getHistory(database: Database): Promise<Answer> {
    // The history calls no operator.
    const options = { database, operatorUrl: "http://127.0.0.1:1", webhook: SETTINGS };
    return send(options, "/history", { method: "GET" });
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface Answer {
    status: number;
    body: unknown;
}
