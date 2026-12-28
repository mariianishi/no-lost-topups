import { logger } from "@no-lost-topups/shared/logger";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp, type AppOptions } from "../../app.js";
import type { Database } from "../../db/connection.js";
import { resetDatabase } from "../../db/reset.js";
import { DEMO_BUYER_ID } from "../../db/seed.js";
import { connectAsApp, connectAsOwner } from "../../db/test-support/test-database.js";
import { SETTINGS } from "../../webhooks/test-support/webhook-fixtures.js";

// The app runs as store_app. The owner empties the tables, and sets what a test needs to find.
let sql: Database;
let owner: Database;

/** A payment as the operator returns it, with an id that shows which top-up it is for. */
const paymentOf = (order: Order, changes: Record<string, unknown> = {}) => ({
    id: `payment-of-${order.reference}`,
    reference: order.reference,
    amount_cents: order.amount_cents,
    currency: "USD",
    status: "processing",
    created_at: new Date().toISOString(),
    ...changes,
});

const pays =
    (status = 201, changes: Record<string, unknown> = {}): Answering =>
    (order) => ({ status, body: JSON.stringify(paymentOf(order, changes)) });

const refuses =
    (status: number): Answering =>
    () => ({ status, body: JSON.stringify({ error: "test_error" }) });

// An operator of this file's own, never the one of the stack.
let answer: Answering;
let calls: { route: string; contentType: string | undefined; order: unknown }[];
let operatorUrl: string;

async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    let text = "";
    for await (const chunk of request) text += String(chunk);
    const order: unknown = text ? JSON.parse(text) : undefined;
    calls.push({
        route: `${request.method} ${request.url}`,
        contentType: request.headers["content-type"],
        order,
    });
    const reply = await answer(order as Order);
    if (reply === "never") return;
    response.writeHead(reply.status, reply.headers);
    response.end(reply.body);
}

const operator = createServer((request, response) => {
    void handle(request, response);
});

async function listen(server: ReturnType<typeof createServer>): Promise<string> {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const close = (server: ReturnType<typeof createServer>) => new Promise((resolve) => server.close(resolve));

beforeAll(async () => {
    sql = await connectAsApp();
    owner = await connectAsOwner();
    operatorUrl = await listen(operator);
});

beforeEach(async () => {
    (await resetDatabase(owner))._unsafeUnwrap();
    answer = pays();
    calls = [];
    vi.spyOn(logger, "info").mockImplementation(() => logger);
    vi.spyOn(logger, "warn").mockImplementation(() => logger);
    vi.spyOn(logger, "error").mockImplementation(() => logger);
});

afterEach(() => {
    vi.restoreAllMocks();
});

afterAll(async () => {
    operator.closeAllConnections();
    await close(operator);
    (await resetDatabase(owner))._unsafeUnwrap();
    await sql.end();
    await owner.end();
});

/** Sends POST /topups to an app of its own. A string is sent as it is, anything else as JSON. */
async function post(body: unknown, options: Partial<AppOptions> = {}) {
    const app = createApp({ database: sql, operatorUrl, webhook: SETTINGS, ...options });
    const response = await app.request("/topups", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: typeof body === "string" ? body : JSON.stringify(body),
    });
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

const newTopup = (amountCents = 5000) => ({
    amount_cents: amountCents,
    idempotency_key: crypto.randomUUID(),
});

const rows = () =>
    owner<
        {
            id: string;
            buyer_id: number;
            amount_cents: number;
            status: string;
            status_reason: string | null;
            operator_operation_id: string | null;
            idempotency_key: string;
        }[]
    > /* sql */ `
    select id, buyer_id, amount_cents, status, status_reason, operator_operation_id, idempotency_key
    from topup
  `;

async function ledgerEntries(): Promise<number> {
    const [row] = await owner<{ count: number }[]> /* sql */ `select count(*)::int as count from ledger_entry`;
    return row!.count;
}

describe("one top-up for one key", () => {
    test("the answer holds the new top-up with its operator payment", async () => {
        const sent = newTopup();

        const response = await post(sent);

        const [row] = await rows();
        expect(response).toEqual({
            status: 201,
            body: {
                id: row!.id,
                amount_cents: 5000,
                status: "pending",
                status_reason: null,
                operator_operation_id: `payment-of-${row!.id}`,
                created_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/) as string,
            },
        });
        expect(row).toMatchObject({
            buyer_id: DEMO_BUYER_ID,
            amount_cents: 5000,
            status: "pending",
            operator_operation_id: `payment-of-${row!.id}`,
            idempotency_key: sent.idempotency_key,
        });
    });

    test("two POSTs at once with one key give one 201, one 200 and one top-up", async () => {
        answer = async (order) => {
            await sleep(50);
            return pays()(order);
        };
        const sent = newTopup();

        const responses = await Promise.all([post(sent), post(sent)]);

        expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
        expect(responses[0].body).toEqual(responses[1].body);
        const all = await rows();
        expect(all).toHaveLength(1);
        expect(all[0]).toMatchObject({ id: responses[0].body.id, buyer_id: DEMO_BUYER_ID });
    });

    test("the operator is asked for the top-up after it is committed", async () => {
        let seen: unknown;
        answer = async (order) => {
            // Another connection, which sees only what is committed.
            seen = await owner /* sql */ `
        select status, operator_operation_id from topup where id = ${order.reference}
      `;
            return pays()(order);
        };

        const response = await post(newTopup());

        expect(seen).toEqual([{ status: "pending", operator_operation_id: null }]);
        expect(calls).toEqual([
            {
                route: "POST /payments",
                contentType: "application/json",
                order: { reference: response.body.id, amount_cents: 5000 },
            },
        ]);
    });

    test.each(["succeeded", "failed"])(
        "a payment answered as %s leaves the top-up pending, with no ledger entry",
        async (status) => {
            answer = pays(201, { status });

            const response = await post(newTopup());

            expect(response.body).toMatchObject({ status: "pending", status_reason: null });
            expect(await rows()).toMatchObject([{ status: "pending", status_reason: null }]);
            expect(await ledgerEntries()).toBe(0);
        },
    );

    test("a repeat returns the current status, and does not call the operator", async () => {
        const sent = newTopup();
        const first = await post(sent);
        await owner /* sql */ `update topup set status = 'confirmed'`;

        const repeated = await post(sent);

        expect(repeated).toEqual({ status: 200, body: { ...first.body, status: "confirmed" } });
        expect(calls).toHaveLength(1);
    });

    test.each(["confirmed", "failed"])(
        "a %s top-up without an operator payment is not sent to the operator",
        async (status) => {
            answer = refuses(400);
            const sent = newTopup();
            await post(sent);
            await owner /* sql */ `update topup set status = ${status}`;
            answer = pays();

            const repeated = await post(sent);

            expect(repeated.status).toBe(200);
            expect(repeated.body).toMatchObject({ status, operator_operation_id: null });
            expect(calls).toHaveLength(1);
        },
    );

    test("a key with another amount is refused and changes nothing", async () => {
        answer = refuses(400);
        const sent = newTopup();
        await post(sent);
        const before = await rows();
        answer = pays();

        const response = await post({ ...sent, amount_cents: 6000 });

        expect(response).toEqual({ status: 409, body: { error: "idempotency_key_conflict" } });
        expect(await rows()).toEqual(before);
        expect(calls).toHaveLength(1);
    });

    test("what was written during the operator call is kept and returned", async () => {
        answer = async (order) => {
            await owner /* sql */ `
        update topup set status = 'confirmed', operator_operation_id = 'written-meanwhile'
        where id = ${order.reference}
      `;
            return pays()(order);
        };

        const response = await post(newTopup());

        expect(response.status).toBe(201);
        expect(response.body).toMatchObject({
            status: "confirmed",
            operator_operation_id: "written-meanwhile",
        });
        expect(await rows()).toMatchObject([{ operator_operation_id: "written-meanwhile" }]);
    });
});

describe("when the operator fails", () => {
    const FAST = { operatorTimeoutMs: 100 };
    const UNAVAILABLE = { status: 503, body: { error: "operator_unavailable" } };

    const unsent = [{ status: "pending", status_reason: null, operator_operation_id: null }];

    test("a closed port gives 503 after 3 attempts, which the log counts", async () => {
        const closed = createServer();
        const url = await listen(closed);
        await close(closed);

        const response = await post(newTopup(), { ...FAST, operatorUrl: url });

        expect(response).toEqual(UNAVAILABLE);
        const [row] = await rows();
        const attempts = vi
            .mocked(logger.warn)
            .mock.calls.filter((call: unknown[]) => call[0] === "operator call failed");
        expect(attempts).toEqual(
            [1, 2, 3].map((attempt) => [
                "operator call failed",
                { topup_id: row!.id, attempt, reason: expect.stringContaining("ECONNREFUSED") as string },
            ]),
        );
        expect(await rows()).toMatchObject(unsent);
    });

    test.each<[string, Answering]>([
        ["always answers 500", refuses(500)],
        ["always answers 503", refuses(503)],
        ["never answers", () => "never"],
    ])("an operator that %s is tried 3 times, and gives 503", async (_name, answering) => {
        answer = answering;

        const response = await post(newTopup(), FAST);

        expect(response).toEqual(UNAVAILABLE);
        expect(calls).toHaveLength(3);
        expect(await rows()).toMatchObject(unsent);
    });

    test.each<[string, Answering]>([
        ["400", refuses(400)],
        ["409", refuses(409)],
        ["302", () => ({ status: 302, headers: { location: "/elsewhere" } })],
        ["202 with the payment", pays(202)],
        ["a payment with another reference", pays(201, { reference: "another-reference" })],
        ["a payment without an id", pays(201, { id: undefined })],
        ["a body that is not JSON", () => ({ status: 201, body: "created" })],
    ])("an answer of %s is not tried again, and gives 503", async (_name, answering) => {
        answer = answering;

        const response = await post(newTopup(), FAST);

        expect(response).toEqual(UNAVAILABLE);
        expect(calls).toHaveLength(1);
        expect(await rows()).toMatchObject(unsent);
    });

    test("a 500 and then a 201 give 201", async () => {
        answer = (order) => (calls.length === 1 ? refuses(500) : pays())(order);

        const response = await post(newTopup(), FAST);

        expect(response.status).toBe(201);
        expect(response.body.operator_operation_id).toBe(`payment-of-${String(response.body.id)}`);
        expect(calls).toHaveLength(2);
    });

    test("once the operator answers, the same key gives the same top-up its payment", async () => {
        answer = refuses(500);
        const sent = newTopup();
        await post(sent, FAST);
        const [row] = await rows();
        answer = pays(200);
        calls = [];

        const repeated = await post(sent, FAST);

        expect(repeated.status).toBe(200);
        expect(repeated.body).toMatchObject({
            id: row!.id,
            status: "pending",
            operator_operation_id: `payment-of-${row!.id}`,
        });
        expect(calls).toMatchObject([{ order: { reference: row!.id, amount_cents: 5000 } }]);
        expect(await rows()).toMatchObject([{ operator_operation_id: `payment-of-${row!.id}` }]);
    });
});

describe("what is refused", () => {
    const INVALID = { status: 400, body: { error: "invalid_request" } };
    const key = "test-key";
    const amount = 5000;

    test.each<[string, unknown]>([
        ["a body that is not JSON", "amount_cents=5000"],
        ["an empty body", ""],
        ["a body of null", "null"],
        ["a missing amount_cents", { idempotency_key: key }],
        ["an amount_cents of 0", { amount_cents: 0, idempotency_key: key }],
        ["an amount_cents of -1", { amount_cents: -1, idempotency_key: key }],
        ["an amount_cents of 1.5", { amount_cents: 1.5, idempotency_key: key }],
        ['an amount_cents of "5000"', { amount_cents: "5000", idempotency_key: key }],
        ["an amount_cents of 2147483648", { amount_cents: 2_147_483_648, idempotency_key: key }],
        ["a missing idempotency_key", { amount_cents: amount }],
        ["an empty idempotency_key", { amount_cents: amount, idempotency_key: "" }],
        ["a number as idempotency_key", { amount_cents: amount, idempotency_key: 5 }],
        ["a key of 201 characters", { amount_cents: amount, idempotency_key: "k".repeat(201) }],
        // Postgres stores no NUL, and would store every unpaired surrogate as the same character.
        ["a key with a NUL", { amount_cents: amount, idempotency_key: "a\u0000b" }],
        ["a key with half a character", { amount_cents: amount, idempotency_key: "a\ud800" }],
        ["an extra field", { amount_cents: amount, idempotency_key: key, currency: "USD" }],
    ])("%s gets 400, adds no top-up and calls no operator", async (_name, body) => {
        const response = await post(body);

        expect(response).toEqual(INVALID);
        expect(await rows()).toEqual([]);
        expect(calls).toEqual([]);
    });

    test.each<[string, object]>([
        ["the largest amount", { amount_cents: 2_147_483_647, idempotency_key: key }],
        ["a key of 200 characters", { amount_cents: amount, idempotency_key: "k".repeat(200) }],
        ["the smallest amount and key", { amount_cents: 1, idempotency_key: "k" }],
    ])("%s is accepted", async (_name, body) => {
        const response = await post(body);

        expect(response.status).toBe(201);
        expect(await rows()).toMatchObject([body]);
    });
});

describe("when the database fails", () => {
    const INTERNAL = { status: 500, body: { error: "internal_error" } };

    test("an ended pool gives 500, and the operator is not called", async () => {
        const ended = await connectAsApp();
        await ended.end();

        const response = await post(newTopup(), { database: ended });

        expect(response).toEqual(INTERNAL);
        expect(calls).toEqual([]);
    });

    test("a refused write of the operator id gives 500", async () => {
        // The id of one payment for two top-ups, which the unique constraint refuses.
        answer = pays(201, { id: "one-payment" });
        await post(newTopup());

        const response = await post(newTopup());

        expect(response).toEqual(INTERNAL);
    });
});

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/** What the store asks the operator for. */
interface Order {
    reference: string;
    amount_cents: number;
}

/** What the fake operator answers, or nothing at all. */
type Answer = { status: number; body?: string; headers?: Record<string, string> } | "never";
type Answering = (order: Order) => Answer | Promise<Answer>;
