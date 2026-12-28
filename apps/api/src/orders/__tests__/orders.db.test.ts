import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "../../app.js";
import type { Database } from "../../db/connection.js";
import { getBalance } from "../../db/ledger.js";
import { resetDatabase } from "../../db/reset.js";
import { APP_ROLE } from "../../db/roles.js";
import { DEMO_BUYER_ID } from "../../db/seed.js";
import { connectAsApp, connectAsOwner } from "../../db/test-support/test-database.js";
import { addTopup, logged, SETTINGS, silenceLogger } from "../../webhooks/test-support/webhook-fixtures.js";

// The app runs as store_app. The owner empties the tables, holds the buyer row and revokes what
// makes a payment fail.
let sql: Database;
let owner: Database;

beforeAll(async () => {
    sql = await connectAsApp();
    owner = await connectAsOwner();
});

beforeEach(async () => {
    (await resetDatabase(owner))._unsafeUnwrap();
    silenceLogger();
});

afterEach(async () => {
    vi.restoreAllMocks();
    await owner /* sql */ `grant insert on ledger_entry to ${owner(APP_ROLE)}`;
});

afterAll(async () => {
    (await resetDatabase(owner))._unsafeUnwrap();
    await sql.end();
    await owner.end();
});

/** Sends POST /orders to an app of its own. A string is sent as it is, anything else as JSON. */
async function post(body: unknown) {
    // No order calls the operator.
    const app = createApp({ database: sql, operatorUrl: "http://127.0.0.1:1", webhook: SETTINGS });
    const response = await app.request("/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: typeof body === "string" ? body : JSON.stringify(body),
    });
    const answer: unknown = await response.json().catch(() => undefined);
    return { status: response.status, body: answer as Record<string, unknown> };
}

const newOrder = (catalogItemId = "headphones") => ({
    catalog_item_id: catalogItemId,
    idempotency_key: crypto.randomUUID(),
});

/** Adds a confirmed top-up with its ledger entry. */
const credit = (amountCents: number) => addTopup(sql, { status: "confirmed", amount_cents: amountCents });

const balance = async () => (await getBalance(owner, DEMO_BUYER_ID))._unsafeUnwrap();

const orderRows = () =>
    owner<OrderRow[]> /* sql */ `
    select id, buyer_id, catalog_item_id, amount_cents, status, idempotency_key
    from "order" order by created_at
  `;

/** The ledger entries of orders. */
const debits = () =>
    owner<{ order_id: string; amount_cents: number }[]> /* sql */ `
    select order_id, amount_cents from ledger_entry where kind = 'order_payment'
  `;

/** Keeps the buyer row locked from another connection, until the returned function is called. */
async function lockBuyerRow(): Promise<() => Promise<void>> {
    const locked = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    const transaction = owner.begin(async (tx) => {
        await tx /* sql */ `select 1 from buyer where id = ${DEMO_BUYER_ID} for update`;
        locked.resolve();
        await released.promise;
    });
    await locked.promise;
    return async () => {
        released.resolve();
        await transaction;
    };
}

/** How many sessions of the test database wait for a lock that another one holds. */
async function waitingSessions(): Promise<number> {
    const [row] = await owner<{ count: number }[]> /* sql */ `
    select count(*)::int as count from pg_stat_activity
    where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0
  `;
    return row!.count;
}

/** Sends the requests while the buyer row is held, and lets it go once all of them wait. */
async function postAtOnce(bodies: unknown[]) {
    const release = await lockBuyerRow();
    const responses = Promise.all(bodies.map(post));
    try {
        // Well within the lock timeout of the app.
        await vi.waitFor(async () => expect(await waitingSessions()).toBe(bodies.length), {
            timeout: 1_500,
            interval: 20,
        });
    } finally {
        await release();
    }
    return responses;
}

describe("paying for an order", () => {
    test("a new order is paid from the balance", async () => {
        await credit(10_000);
        const sent = newOrder();

        const response = await post(sent);

        const [row] = await orderRows();
        expect(response).toEqual({
            status: 201,
            body: {
                id: row!.id,
                catalog_item_id: "headphones",
                amount_cents: 8000,
                status: "paid",
                created_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/) as string,
            },
        });
        expect(row).toMatchObject({ buyer_id: DEMO_BUYER_ID, status: "paid", idempotency_key: sent.idempotency_key });
        expect(await debits()).toEqual([{ order_id: row!.id, amount_cents: -8000 }]);
        expect(await balance()).toBe(2000);
        const aNumber: unknown = expect.any(Number);
        expect(logged("info", "order paid")).toEqual([{ order_id: row!.id, duration_ms: aNumber }]);
    });

    test("two orders at once on a balance for one give one paid and one rejected", async () => {
        await credit(10_000);

        const responses = await postAtOnce([newOrder("headphones"), newOrder("keyboard")]);

        expect(responses.map((response) => response.status)).toEqual([201, 201]);
        expect(responses.map((response) => response.body.status).sort()).toEqual(["paid", "rejected"]);
        const rows = await orderRows();
        expect(rows).toHaveLength(2);
        const paid = rows.find((row) => row.status === "paid");
        expect(await debits()).toEqual([{ order_id: paid!.id, amount_cents: -8000 }]);
        expect(await balance()).toBe(2000);
        expect(logged("info", "order paid")).toHaveLength(1);
        expect(logged("info", "order rejected")).toHaveLength(1);
    });

    test("a balance of the price pays the item and ends at 0", async () => {
        await credit(8000);

        const response = await post(newOrder());

        expect(response.body).toMatchObject({ status: "paid", amount_cents: 8000 });
        expect(await balance()).toBe(0);
    });

    test("a balance one cent short gets the order rejected, with no ledger entry", async () => {
        await credit(7999);

        const response = await post(newOrder());

        expect(response.status).toBe(201);
        expect(response.body).toMatchObject({ status: "rejected", amount_cents: 8000 });
        expect(await orderRows()).toMatchObject([{ status: "rejected", amount_cents: 8000 }]);
        expect(await debits()).toEqual([]);
        expect(await balance()).toBe(7999);
        const aNumber: unknown = expect.any(Number);
        expect(logged("info", "order rejected")).toEqual([{ order_id: response.body.id, duration_ms: aNumber }]);
    });

    test("a phone case costs 3000", async () => {
        await credit(3000);

        const response = await post(newOrder("phone-case"));

        expect(response.body).toMatchObject({ catalog_item_id: "phone-case", status: "paid", amount_cents: 3000 });
        expect(await balance()).toBe(0);
    });
});

describe("a repeated key", () => {
    test("two requests at once with one key give one 201, one 200 and one debit", async () => {
        await credit(10_000);
        const sent = newOrder();

        const responses = await postAtOnce([sent, sent]);

        expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
        expect(responses[0]!.body).toEqual(responses[1]!.body);
        expect(await orderRows()).toMatchObject([{ id: responses[0]!.body.id, status: "paid" }]);
        expect(await debits()).toEqual([{ order_id: responses[0]!.body.id, amount_cents: -8000 }]);
        expect(await balance()).toBe(2000);
        const aNumber: unknown = expect.any(Number);
        expect(logged("info", "order repeated")).toEqual([{ order_id: responses[0]!.body.id, duration_ms: aNumber }]);
    });

    test("a key with another item is refused and changes nothing", async () => {
        await credit(20_000);
        const sent = newOrder("headphones");
        const first = await post(sent);
        const before = { orders: await orderRows(), debits: await debits() };

        const response = await post({ ...sent, catalog_item_id: "keyboard" });

        expect(response).toEqual({ status: 409, body: { error: "idempotency_key_conflict" } });
        expect({ orders: await orderRows(), debits: await debits() }).toEqual(before);
        expect(await balance()).toBe(12_000);
        const aNumber: unknown = expect.any(Number);
        expect(logged("warn", "order request failed")).toEqual([
            { error: "idempotency_key_conflict", order_id: first.body.id, duration_ms: aNumber },
        ]);
    });

    test("the key of a rejected order stays rejected after a credit", async () => {
        const sent = newOrder();
        const first = await post(sent);
        await credit(10_000);

        const repeated = await post(sent);

        expect(first.body.status).toBe("rejected");
        expect(repeated).toEqual({ status: 200, body: first.body });
        expect(await orderRows()).toHaveLength(1);
        expect(await debits()).toEqual([]);
        expect(await balance()).toBe(10_000);
    });
});

describe("when the database fails", () => {
    const INTERNAL = { status: 500, body: { error: "internal_error" } };

    /** After a failed request: it was logged, and nothing was written. */
    async function expectNothingWritten(): Promise<void> {
        const aString: unknown = expect.any(String);
        const aNumber: unknown = expect.any(Number);
        expect(logged("error", "order request failed")).toEqual([
            { error: "internal_error", reason: aString, duration_ms: aNumber },
        ]);
        expect(await orderRows()).toEqual([]);
        expect(await balance()).toBe(10_000);
    }

    test("a refused ledger entry leaves no order, and the same key pays later", async () => {
        await credit(10_000);
        const sent = newOrder();
        await owner /* sql */ `revoke insert on ledger_entry from ${owner(APP_ROLE)}`;

        const response = await post(sent);

        expect(response).toEqual(INTERNAL);
        await expectNothingWritten();
        await owner /* sql */ `grant insert on ledger_entry to ${owner(APP_ROLE)}`;
        const again = await post(sent);
        expect(again).toMatchObject({ status: 201, body: { status: "paid" } });
        expect(await balance()).toBe(2000);
    });

    test("a buyer row held past the lock timeout leaves no order, and the same key pays later", async () => {
        await credit(10_000);
        const sent = newOrder();
        const release = await lockBuyerRow();

        const response = await post(sent).finally(release);

        expect(response).toEqual(INTERNAL);
        await expectNothingWritten();
        const again = await post(sent);
        expect(again).toMatchObject({ status: 201, body: { status: "paid" } });
        expect(await balance()).toBe(2000);
    });
});

describe("what is refused", () => {
    const key = "test-key";

    test.each<[string, unknown]>([
        ["a body that is not JSON", "catalog_item_id=headphones"],
        ["a missing catalog_item_id", { idempotency_key: key }],
        ["an unknown item", { catalog_item_id: "laptop", idempotency_key: key }],
        // Postgres refuses a statement with a NUL in it.
        ["an item with a NUL", { catalog_item_id: "a\u0000b", idempotency_key: key }],
        ["a missing idempotency_key", { catalog_item_id: "headphones" }],
        ["an empty idempotency_key", { catalog_item_id: "headphones", idempotency_key: "" }],
        ["a key of 201 characters", { catalog_item_id: "headphones", idempotency_key: "k".repeat(201) }],
        ["an extra field", { catalog_item_id: "headphones", idempotency_key: key, amount_cents: 1 }],
    ])("%s gets 400 and adds no order", async (_name, body) => {
        await credit(10_000);

        const response = await post(body);

        expect(response).toEqual({ status: 400, body: { error: "invalid_request" } });
        expect(await orderRows()).toEqual([]);
        expect(await balance()).toBe(10_000);
    });
});

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

interface OrderRow {
    id: string;
    buyer_id: number;
    catalog_item_id: string;
    amount_cents: number;
    status: string;
    idempotency_key: string;
}
