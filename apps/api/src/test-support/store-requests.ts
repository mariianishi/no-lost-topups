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

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface Answer {
    status: number;
    body: unknown;
}
