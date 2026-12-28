import { execFile } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { API, OPERATOR, paymentsOf, resetOperator, setScenario, type Topup } from "./support.js";

// The store API, the operator and the database of the Compose stack. The top-ups and their credits
// stay in the demo database.

// The placeholder that Compose falls back to, and that .env.example holds.
const SECRET = "local-only-webhook-secret";

const CREDIT = [{ amount_cents: 5000, source: "webhook" }];

test.use({ baseURL: API });

test.beforeEach(async ({ request }) => {
    await setScenario(request, "deliver");
});

test.afterEach(async ({ request }) => {
    await resetOperator(request);
});

/** The rows of a query on the demo database, read as agent_readonly. */
async function storeRows(select: string): Promise<unknown[]> {
    const query = /* sql */ `select coalesce(jsonb_agg(found), '[]') from (${select}) as found`;
    const { stdout } = await promisify(execFile)("./scripts/db-query.sh", ["store", query]);
    // The third line, under the name of the column and its underline.
    return JSON.parse(stdout.split("\n")[2]!) as unknown[];
}

const ledgerOf = (topupId: string) =>
    storeRows(/* sql */ `select amount_cents, source from ledger_entry where topup_id = '${topupId}'`);

const eventsOf = (eventId: string) =>
    storeRows(/* sql */ `select processing_state from webhook_event where event_id = '${eventId}'`);

/** Sends the request of a new top-up again, which answers with the top-up as it is now. */
async function topupOf(request: APIRequestContext, data: TopupRequest): Promise<Topup> {
    const response = await request.post("/topups", { data });
    expect(response.status()).toBe(200);
    return (await response.json()) as Topup;
}

async function createTopup(request: APIRequestContext): Promise<{ data: TopupRequest; topup: Topup }> {
    const data = { amount_cents: 5000, idempotency_key: randomUUID() };
    const response = await request.post("/topups", { data });
    expect(response.status()).toBe(201);
    return { data, topup: (await response.json()) as Topup };
}

async function waitForConfirmed(request: APIRequestContext, data: TopupRequest): Promise<void> {
    await expect.poll(async () => (await topupOf(request, data)).status, { timeout: 15_000 }).toBe("confirmed");
}

/** The signature header of the body, as if it was sent this many seconds from now. */
function signatureOf(body: string, offsetSeconds: number): string {
    const timestamp = Math.floor(Date.now() / 1000) + offsetSeconds;
    const signature = createHmac("sha256", SECRET).update(`${timestamp}.${body}`).digest("hex");
    return `t=${timestamp},v1=${signature}`;
}

test("under deliver a $50 top-up is confirmed, and credited once also after a resend", async ({ request }) => {
    const { data, topup } = await createTopup(request);

    await waitForConfirmed(request, data);
    expect(await ledgerOf(topup.id)).toEqual(CREDIT);

    const resent = await request.post(`${OPERATOR}/test/payments/${topup.operator_operation_id}/webhook`);
    expect(resent.status()).toBe(202);
    const { event_id } = (await resent.json()) as { event_id: string };
    await expect.poll(() => eventsOf(event_id), { timeout: 10_000 }).toEqual([{ processing_state: "processed" }]);
    expect(await ledgerOf(topup.id)).toEqual(CREDIT);
});

test("an unsigned or stale event gets 401 and changes nothing, and signed now it confirms", async ({ request }) => {
    await setScenario(request, "drop");
    const { data, topup } = await createTopup(request);
    const [payment] = await paymentsOf(request, topup.id);
    expect(payment).toMatchObject({ reference: topup.id, status: "succeeded" });
    const eventId = randomUUID();
    const body = JSON.stringify({ event_id: eventId, payment });
    const send = (signature?: string) =>
        request.post("/webhooks", {
            // As bytes, so what is sent is what was signed.
            data: Buffer.from(body),
            headers: {
                "content-type": "application/json",
                ...(signature && { "operator-signature": signature }),
            },
        });

    for (const signature of [undefined, signatureOf(body, -360)]) {
        const rejected = await send(signature);
        expect(rejected.status()).toBe(401);
        expect(await rejected.json()).toEqual({ error: "invalid_signature" });
    }
    expect(await eventsOf(eventId)).toEqual([]);
    expect(await topupOf(request, data)).toEqual(topup);
    expect(topup.status).toBe("pending");

    const accepted = await send(signatureOf(body, 0));

    expect(accepted.status()).toBe(200);
    expect(await accepted.json()).toEqual({ received: true });
    await waitForConfirmed(request, data);
    expect(await ledgerOf(topup.id)).toEqual(CREDIT);
});

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

interface TopupRequest {
    amount_cents: number;
    idempotency_key: string;
}
