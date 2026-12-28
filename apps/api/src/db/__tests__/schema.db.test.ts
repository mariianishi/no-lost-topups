import { afterAll, beforeAll, beforeEach, describe, expect, inject, test } from "vitest";
import { openDatabase, type Database } from "../connection.js";
import { maintenanceUrl } from "../database-url.js";
import { resetDatabase } from "../reset.js";
import { CATALOG, DEMO_BUYER_ID } from "../seed.js";
import { checkConnectedDatabase, connectAsApp, connectAsOwner } from "../test-support/test-database.js";

const UNIQUE_VIOLATION = "23505";
const CHECK_VIOLATION = "23514";

// The rows are written as the app writes them. The owner only empties the tables.
let sql: Database;
let owner: Database;

beforeAll(async () => {
    sql = await connectAsApp();
    owner = await connectAsOwner();
});

beforeEach(async () => {
    (await resetDatabase(owner))._unsafeUnwrap();
});

afterAll(async () => {
    await sql.end();
    await owner.end();
});

async function insertTopup(values: Record<string, string | number> = {}): Promise<string> {
    const row = {
        buyer_id: DEMO_BUYER_ID,
        amount_cents: 5000,
        idempotency_key: crypto.randomUUID(),
        ...values,
    };
    const [topup] = await sql<{ id: string }[]> /* sql */ `insert into topup ${sql(row)} returning id`;
    return topup!.id;
}

async function insertOrder(values: Record<string, string | number> = {}): Promise<string> {
    const row = {
        buyer_id: DEMO_BUYER_ID,
        catalog_item_id: "phone-case",
        amount_cents: 3000,
        status: "paid",
        idempotency_key: crypto.randomUUID(),
        ...values,
    };
    const [order] = await sql<{ id: string }[]> /* sql */ `insert into "order" ${sql(row)} returning id`;
    return order!.id;
}

function insertLedgerEntry(row: Partial<LedgerRow> & Pick<LedgerRow, "kind" | "amount_cents">) {
    return sql /* sql */ `insert into ledger_entry ${sql({ buyer_id: DEMO_BUYER_ID, ...row })}`;
}

const credit = (topupId: string) => ({
    kind: "topup",
    amount_cents: 5000,
    topup_id: topupId,
    source: "webhook",
});

const debit = (orderId: string) => ({
    kind: "order_payment",
    amount_cents: -3000,
    order_id: orderId,
});

test("the seed holds one buyer and the three items, and no other row", async () => {
    const items = await sql /* sql */ `select id, name, price_cents from catalog_item order by id`;
    const [counts] = await sql /* sql */ `
    select
      (select count(*) from buyer)::int as buyers,
      (select count(*) from topup)::int as topups,
      (select count(*) from "order")::int as orders,
      (select count(*) from ledger_entry)::int as ledger,
      (select count(*) from webhook_event)::int as events,
      (select count(*) from reconciliation_run)::int as runs
  `;

    expect([...items]).toEqual(CATALOG);
    expect(counts).toEqual({ buyers: 1, topups: 0, orders: 0, ledger: 0, events: 0, runs: 0 });
});

describe("the database refuses", () => {
    test("a second ledger entry for one top-up", async () => {
        const topupId = await insertTopup({ status: "confirmed" });
        await insertLedgerEntry(credit(topupId));

        await expect(insertLedgerEntry(credit(topupId))).rejects.toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint_name: "ledger_entry_topup_id_key",
        });
    });

    test("a second ledger entry for one order", async () => {
        const orderId = await insertOrder();
        await insertLedgerEntry(debit(orderId));

        await expect(insertLedgerEntry(debit(orderId))).rejects.toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint_name: "ledger_entry_order_id_key",
        });
    });

    test("a repeated operator_operation_id", async () => {
        await insertTopup({ operator_operation_id: "op-1" });

        await expect(insertTopup({ operator_operation_id: "op-1" })).rejects.toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint_name: "topup_operator_operation_id_key",
        });
    });

    test("a repeated top-up idempotency_key", async () => {
        await insertTopup({ idempotency_key: "key-1" });

        await expect(insertTopup({ idempotency_key: "key-1" })).rejects.toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint_name: "topup_idempotency_key_key",
        });
    });

    test("a repeated order idempotency_key", async () => {
        await insertOrder({ idempotency_key: "key-1" });

        await expect(insertOrder({ idempotency_key: "key-1" })).rejects.toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint_name: "order_idempotency_key_key",
        });
    });

    test("a repeated event_id", async () => {
        const insertEvent = () => sql /* sql */ `insert into webhook_event (event_id, payload) values ('evt-1', '{}')`;
        await insertEvent();

        await expect(insertEvent()).rejects.toMatchObject({
            code: UNIQUE_VIOLATION,
            constraint_name: "webhook_event_event_id_key",
        });
    });

    test.each([0, -1])("a top-up of %i cents", async (amount) => {
        await expect(insertTopup({ amount_cents: amount })).rejects.toMatchObject({
            code: CHECK_VIOLATION,
            constraint_name: "topup_amount_cents_check",
        });
    });

    // Each case is one change to a valid credit or debit.
    test.each<[string, "credit" | "debit", Partial<LedgerRow>]>([
        ["a top-up entry with a negative amount", "credit", { amount_cents: -5000 }],
        ["a top-up entry of zero", "credit", { amount_cents: 0 }],
        ["a top-up entry with no topup_id", "credit", { topup_id: null }],
        ["a top-up entry with an order_id too", "credit", { order_id: "order" }],
        ["a top-up entry of the other kind", "credit", { kind: "order_payment", source: null }],
        ["a payment entry with a positive amount", "debit", { amount_cents: 3000 }],
        ["a payment entry of zero", "debit", { amount_cents: 0 }],
        ["a payment entry with no order_id", "debit", { order_id: null }],
        ["a payment entry with a topup_id too", "debit", { topup_id: "topup" }],
        ["a payment entry of the other kind", "debit", { kind: "topup", source: "webhook" }],
    ])("%s", async (_name, base, change) => {
        const ids = { topup: await insertTopup(), order: await insertOrder() };
        const row: Partial<LedgerRow> = { ...change };
        if (row.order_id) row.order_id = ids.order;
        if (row.topup_id) row.topup_id = ids.topup;
        const valid = base === "credit" ? credit(ids.topup) : debit(ids.order);

        await expect(insertLedgerEntry({ ...valid, ...row })).rejects.toMatchObject({
            code: CHECK_VIOLATION,
        });
    });

    test("a top-up entry with no source, and a payment entry with one", async () => {
        const topupId = await insertTopup();
        const orderId = await insertOrder();

        await expect(insertLedgerEntry({ ...credit(topupId), source: null })).rejects.toMatchObject({
            constraint_name: "ledger_entry_origin_check",
        });
        await expect(insertLedgerEntry({ ...debit(orderId), source: "webhook" })).rejects.toMatchObject({
            constraint_name: "ledger_entry_origin_check",
        });
    });

    test("a recovered credit with no reconciliation run", async () => {
        const topupId = await insertTopup();

        await expect(insertLedgerEntry({ ...credit(topupId), source: "reconciliation" })).rejects.toMatchObject({
            constraint_name: "ledger_entry_origin_check",
        });
    });
});

test("a recovered credit is stored with its reconciliation run", async () => {
    const topupId = await insertTopup({ status: "confirmed" });
    const [run] = await sql<{ id: string }[]> /* sql */ `
    insert into reconciliation_run (trigger) values ('manual') returning id
  `;

    await insertLedgerEntry({
        ...credit(topupId),
        source: "reconciliation",
        reconciliation_run_id: run!.id,
    });

    const [entry] = await sql /* sql */ `select source from ledger_entry where topup_id = ${topupId}`;
    expect(entry).toEqual({ source: "reconciliation" });
});

test.each(["testDatabaseUrl", "testDatabaseOwnerUrl"] as const)(
    "the database that %s connected to is checked, not only the URL",
    async (key) => {
        // A pool on another database: no URL that passes the guard can lead there.
        const other = (await openDatabase(maintenanceUrl(inject(key))))._unsafeUnwrap();

        const { message } = (await checkConnectedDatabase(other))._unsafeUnwrapErr();

        expect(message).toBe('Refusing the database "postgres": its name does not end with _test');
    },
);

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

interface LedgerRow {
    kind: string;
    amount_cents: number;
    topup_id: string | null;
    order_id: string | null;
    source: string | null;
    reconciliation_run_id: string | null;
}
