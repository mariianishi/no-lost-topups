// Two buyers stay apart: a credit, a payment and the history of one never touch the other. The app
// itself serves one buyer, and no endpoint takes another, so the second one and its top-up are
// inserted here, and its history is read with the query of the database. Its credit goes through
// reconciliation, which finds the buyer on the top-up.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { Database } from "../db/connection.js";
import { readOperations } from "../db/history.js";
import { getBalance } from "../db/ledger.js";
import { resetDatabase } from "../db/reset.js";
import { DEMO_BUYER_ID } from "../db/seed.js";
import { connectAsApp, connectAsOwner } from "../db/test-support/test-database.js";
import { startFakeOperator, type FakeOperator } from "../test-support/fake-operator.js";
import { getHistory, postOrder, postRun, postTopup, postWebhook, RECEIVED } from "../test-support/store-requests.js";
import { ledgerRows } from "../webhooks/__tests__/test-support/ledger-rows.js";
import { addTopup, eventOf, silenceLogger, triedEvents } from "../webhooks/test-support/webhook-fixtures.js";

const OTHER_BUYER_ID = 2;

// The app runs as store_app, and the tests read as it. The owner only empties the tables.
let sql: Database;
let owner: Database;
let operator: FakeOperator;

beforeAll(async () => {
    sql = await connectAsApp();
    owner = await connectAsOwner();
    operator = await startFakeOperator();
});

beforeEach(async () => {
    (await resetDatabase(owner))._unsafeUnwrap();
    operator.forget();
    silenceLogger();
});

afterEach(async () => {
    // No event is still being processed when the next reset empties the tables.
    await triedEvents(sql);
    vi.restoreAllMocks();
});

afterAll(async () => {
    await operator.close();
    // The second buyer does not reach another file.
    (await resetDatabase(owner))._unsafeUnwrap();
    await sql.end();
    await owner.end();
});

const balanceOf = async (buyerId: number) => (await getBalance(sql, buyerId))._unsafeUnwrap();

/**
 * Gives each buyer a pending top-up, and credits the one of the demo buyer by its webhook and the
 * other one by a reconciliation run.
 */
async function creditBoth() {
    const created = await postTopup(sql, operator.url, { amount_cents: 5000, idempotency_key: randomUUID() });
    expect(created).toMatchObject({ status: 201, body: { status: "pending", amount_cents: 5000 } });
    const own = created.body as { id: string; amount_cents: number };
    await sql /* sql */ `insert into buyer (id) values (${OTHER_BUYER_ID})`;
    const other = await addTopup(sql, { buyer_id: OTHER_BUYER_ID, amount_cents: 20_000 });
    operator.pay(other);

    const event = eventOf(own);
    expect(await postWebhook(sql, event)).toEqual(RECEIVED);
    expect(await triedEvents(sql)).toMatchObject([
        { event_id: event.event_id, processing_state: "processed", attempts: 0 },
    ]);
    expect(await postRun(sql, operator.url)).toMatchObject({
        status: 201,
        body: { recovered_count: 1, recovered: [{ topup_id: other.id, amount_cents: 20_000 }] },
    });
    return { own, other };
}

/** Asks for a keyboard, which costs more than the demo buyer has, and then for a phone case. */
async function orderTwice() {
    const order = (item: string) => postOrder(sql, { catalog_item_id: item, idempotency_key: randomUUID() });
    const keyboard = await order("keyboard");
    expect(keyboard).toMatchObject({ status: 201, body: { status: "rejected", amount_cents: 8000 } });
    const phoneCase = await order("phone-case");
    expect(phoneCase).toMatchObject({ status: 201, body: { status: "paid", amount_cents: 3000 } });
    return { keyboard: keyboard.body as { id: string }, phoneCase: phoneCase.body as { id: string } };
}

test("a webhook and a reconciliation run each credit the buyer of the top-up", async () => {
    const { own, other } = await creditBoth();

    expect(await balanceOf(DEMO_BUYER_ID)).toBe(5000);
    expect(await balanceOf(OTHER_BUYER_ID)).toBe(20_000);
    expect(await ledgerRows(sql)).toEqual([
        { topup_id: own.id, amount_cents: 5000, source: "webhook" },
        { topup_id: other.id, amount_cents: 20_000, source: "reconciliation" },
    ]);
});

test("an order is paid from the balance of its own buyer only", async () => {
    await creditBoth();

    await orderTwice();

    expect(await balanceOf(DEMO_BUYER_ID)).toBe(2000);
    expect(await balanceOf(OTHER_BUYER_ID)).toBe(20_000);
});

test("the history of a buyer has their own balance and operations only", async () => {
    const { own, other } = await creditBoth();
    const { keyboard, phoneCase } = await orderTwice();

    const history = await getHistory(sql);
    const listed = await sql.begin(async (tx) =>
        (await readOperations(tx, OTHER_BUYER_ID, { after: undefined, limit: 10 }))._unsafeUnwrap(),
    );

    expect(history).toMatchObject({ status: 200, body: { balance_cents: 2000 } });
    const { operations } = history.body as { operations: { id: string }[] };
    expect(operations.map(({ id }) => id)).toEqual([phoneCase.id, keyboard.id, own.id]);
    expect(listed.map(({ operation }) => operation)).toMatchObject([
        { id: other.id, type: "topup", status: "confirmed", balance_effect_cents: 20_000 },
    ]);
});
