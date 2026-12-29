import type { Result } from "neverthrow";
import { afterAll, beforeAll, beforeEach, describe, expect, expectTypeOf, test } from "vitest";
import { applyPayment, type Applied } from "../../apply-payment.js";
import type { Database, Transaction } from "../connection.js";
import { appendLedgerEntry, getBalance, type NewLedgerEntry } from "../ledger.js";
import { resetDatabase } from "../reset.js";
import { DEMO_BUYER_ID } from "../seed.js";
import { holdLock, untilWaiting } from "../test-support/locks.js";
import { connectAsApp, connectAsOwner } from "../test-support/test-database.js";

const OTHER_BUYER_ID = 2;
const UNIQUE_VIOLATION = "23505";
const FOREIGN_KEY_VIOLATION = "23503";
const LOCK_NOT_AVAILABLE = "55P03";
const TOPUP_MATCH = "ledger_entry_topup_match_fkey";
const ORDER_MATCH = "ledger_entry_order_match_fkey";

// What the app does runs as store_app. The owner empties the tables and watches the waiting sessions.
let sql: Database;
let owner: Database;

beforeAll(async () => {
    sql = await connectAsApp();
    owner = await connectAsOwner();
});

beforeEach(async () => {
    (await resetDatabase(owner))._unsafeUnwrap();
    await sql /* sql */ `insert into buyer (id) values (${OTHER_BUYER_ID})`;
});

afterAll(async () => {
    (await resetDatabase(owner))._unsafeUnwrap();
    await sql.end();
    await owner.end();
});

async function insertTopup(amountCents: number, status = "confirmed", buyerId = DEMO_BUYER_ID): Promise<string> {
    const row = {
        buyer_id: buyerId,
        amount_cents: amountCents,
        status,
        idempotency_key: crypto.randomUUID(),
    };
    const [topup] = await sql<{ id: string }[]> /* sql */ `insert into topup ${sql(row)} returning id`;
    return topup!.id;
}

async function insertOrder(amountCents: number, status = "paid", buyerId = DEMO_BUYER_ID): Promise<string> {
    const row = {
        buyer_id: buyerId,
        catalog_item_id: "phone-case",
        amount_cents: amountCents,
        status,
        idempotency_key: crypto.randomUUID(),
    };
    const [order] = await sql<{ id: string }[]> /* sql */ `insert into "order" ${sql(row)} returning id`;
    return order!.id;
}

const credit = (topupId: string, amountCents: number, buyerId = DEMO_BUYER_ID): NewLedgerEntry => ({
    kind: "topup",
    topupId,
    source: "webhook",
    amountCents,
    buyerId,
});

const debit = (orderId: string, amountCents: number, buyerId = DEMO_BUYER_ID): NewLedgerEntry => ({
    kind: "order_payment",
    orderId,
    amountCents,
    buyerId,
});

/** Appends in a transaction of its own, and rolls it back on an error, as a caller must. */
function append(entry: NewLedgerEntry): Promise<Result<void, Error>> {
    return sql.begin(async (tx) => {
        const result = await appendLedgerEntry(tx, entry);
        if (result.isErr()) await tx.rollback();
        return result;
    });
}

async function balance(buyerId = DEMO_BUYER_ID, on: Database | Transaction = sql): Promise<number> {
    return (await getBalance(on, buyerId))._unsafeUnwrap();
}

/** The sum that the balance has to equal, added up by the test itself. */
async function sumOfEntries(buyerId = DEMO_BUYER_ID): Promise<number> {
    const [row] = await sql<{ total: string }[]> /* sql */ `
    select coalesce(sum(amount_cents), 0) as total from ledger_entry where buyer_id = ${buyerId}
  `;
    return Number(row!.total);
}

async function countEntries(): Promise<number> {
    const [row] = await sql<{ count: number }[]> /* sql */ `select count(*)::int as count from ledger_entry`;
    return row!.count;
}

/** The column itself, read by the test. */
async function storedBalance(buyerId = DEMO_BUYER_ID): Promise<number> {
    const [row] = await sql<{ balance_cents: string }[]> /* sql */ `
    select balance_cents from buyer where id = ${buyerId}
  `;
    return Number(row!.balance_cents);
}

/** getBalance, the column and the entries of the buyer all have to give the same. */
async function expectStored(buyerId: number, cents: number): Promise<void> {
    expect(await balance(buyerId), "getBalance").toBe(cents);
    expect(await storedBalance(buyerId), "buyer.balance_cents").toBe(cents);
    expect(await sumOfEntries(buyerId), "the entries").toBe(cents);
}

describe("the balance is the sum of the entries of the buyer", () => {
    async function expectBalance(cents: number): Promise<void> {
        expect(await balance()).toBe(cents);
        expect(await sumOfEntries()).toBe(cents);
    }

    test("through a $100 top-up and an $80 payment", async () => {
        await expectBalance(0);

        (await append(credit(await insertTopup(10000), 10000)))._unsafeUnwrap();
        await expectBalance(10000);

        (await append(debit(await insertOrder(8000), -8000)))._unsafeUnwrap();
        await expectBalance(2000);
    });

    test("and the entries of another buyer change nothing", async () => {
        (await append(credit(await insertTopup(10000), 10000)))._unsafeUnwrap();

        const topupId = await insertTopup(7000, "confirmed", OTHER_BUYER_ID);
        (await append(credit(topupId, 7000, OTHER_BUYER_ID)))._unsafeUnwrap();
        const orderId = await insertOrder(3000, "paid", OTHER_BUYER_ID);
        (await append(debit(orderId, -3000, OTHER_BUYER_ID)))._unsafeUnwrap();

        await expectBalance(10000);
        expect(await balance(OTHER_BUYER_ID)).toBe(4000);
        expect(await sumOfEntries(OTHER_BUYER_ID)).toBe(4000);
    });

    test("and it is exact above the largest amount of one entry", async () => {
        const amount = 2_000_000_000;

        (await append(credit(await insertTopup(amount), amount)))._unsafeUnwrap();
        (await append(credit(await insertTopup(amount), amount)))._unsafeUnwrap();

        await expectBalance(4_000_000_000);
    });
});

describe("the stored balance", () => {
    test("equals the entries of each buyer after refused and rolled back ones", async () => {
        const credited = credit(await insertTopup(10000), 10000);
        const paid = debit(await insertOrder(8000), -8000);
        (await append(credited))._unsafeUnwrap();
        (await append(paid))._unsafeUnwrap();

        for (const entry of [credited, paid]) {
            expect((await append(entry))._unsafeUnwrapErr().cause).toMatchObject({ code: UNIQUE_VIOLATION });
        }
        const rolledBack = credit(await insertTopup(5000), 5000);
        await sql.begin(async (tx) => {
            (await appendLedgerEntry(tx, rolledBack))._unsafeUnwrap();
            await tx.rollback();
        });
        const otherTopupId = await insertTopup(7000, "confirmed", OTHER_BUYER_ID);
        (await append(credit(otherTopupId, 7000, OTHER_BUYER_ID)))._unsafeUnwrap();

        await expectStored(DEMO_BUYER_ID, 2000);
        await expectStored(OTHER_BUYER_ID, 7000);
    });

    test("keeps both of two credits that are written at once", async () => {
        const first = credit(await insertTopup(5000), 5000);
        const second = credit(await insertTopup(3000), 3000);
        const commitFirst = await holdLock(sql, async (tx) => {
            (await appendLedgerEntry(tx, first))._unsafeUnwrap();
        });

        const waiting = append(second);
        await untilWaiting(owner, 1).finally(commitFirst);
        (await waiting)._unsafeUnwrap();

        await expectStored(DEMO_BUYER_ID, 8000);
    });

    test("is not written when the buyer row stays locked, and neither is the credit", async () => {
        const topupId = await insertTopup(5000, "pending");
        const payment = { id: "payment-1", status: "succeeded", amount_cents: 5000, currency: "USD" } as const;
        const apply = (): Promise<Result<Applied, Error>> =>
            sql.begin(async (tx) => {
                const result = await applyPayment(tx, { source: "webhook" }, topupId, payment, new Date());
                if (result.isErr()) await tx.rollback();
                return result;
            });
        const topupStatus = async () => {
            const [topup] = await sql<{ status: string }[]> /* sql */ `select status from topup where id = ${topupId}`;
            return topup!.status;
        };

        const release = await holdLock(
            sql,
            (tx) => tx /* sql */ `select 1 from buyer where id = ${DEMO_BUYER_ID} for no key update`,
        );
        const refused = await apply().finally(release);

        expect(refused._unsafeUnwrapErr().cause).toMatchObject({ code: LOCK_NOT_AVAILABLE });
        expect(await topupStatus()).toBe("pending");
        expect(await countEntries()).toBe(0);
        await expectStored(DEMO_BUYER_ID, 0);

        expect((await apply())._unsafeUnwrap()).toMatchObject({ credited: true });

        expect(await topupStatus()).toBe("confirmed");
        expect(await countEntries()).toBe(1);
        await expectStored(DEMO_BUYER_ID, 5000);
    });

    test("is 0 for an unknown buyer", async () => {
        expect(await balance(99)).toBe(0);
    });
});

test("a recovered top-up is stored with its source and reconciliation run", async () => {
    const topupId = await insertTopup(5000);
    const [run] = await sql<{ id: string }[]> /* sql */ `
    insert into reconciliation_run (trigger) values ('manual') returning id
  `;

    const entry: NewLedgerEntry = {
        kind: "topup",
        topupId,
        source: "reconciliation",
        reconciliationRunId: run!.id,
        amountCents: 5000,
        buyerId: DEMO_BUYER_ID,
    };
    (await append(entry))._unsafeUnwrap();

    const entries = await sql /* sql */ `select source, reconciliation_run_id from ledger_entry`;
    expect([...entries]).toEqual([{ source: "reconciliation", reconciliation_run_id: run!.id }]);
});

test.each<[string, string, () => Promise<NewLedgerEntry>]>([
    ["top-up", "ledger_entry_topup_id_key", async () => credit(await insertTopup(5000), 5000)],
    ["order", "ledger_entry_order_id_key", async () => debit(await insertOrder(3000), -3000)],
])("a second entry for one %s is refused, and the balance stays", async (_name, constraint, make) => {
    const entry = await make();
    (await append(entry))._unsafeUnwrap();
    const before = await balance();

    const error = (await append(entry))._unsafeUnwrapErr();

    expect(error.cause).toMatchObject({ code: UNIQUE_VIOLATION, constraint_name: constraint });
    expect(await countEntries()).toBe(1);
    expect(await balance()).toBe(before);
});

test("a transaction that rolls back keeps neither the status nor the entry", async () => {
    const topupId = await insertTopup(5000, "pending");

    await sql.begin(async (tx) => {
        await tx /* sql */ `update topup set status = 'confirmed' where id = ${topupId}`;
        (await appendLedgerEntry(tx, credit(topupId, 5000)))._unsafeUnwrap();

        expect(await balance(DEMO_BUYER_ID, tx)).toBe(5000);
        expect(await balance()).toBe(0);
        await tx.rollback();
    });

    const [topup] = await sql /* sql */ `select status from topup where id = ${topupId}`;
    expect(topup).toEqual({ status: "pending" });
    expect(await countEntries()).toBe(0);
    expect(await balance()).toBe(0);
});

test("a pool does not type check where a transaction is needed", () => {
    // Checked by `pnpm run typecheck`, and not when the test runs.
    expectTypeOf<Database>().not.toExtend<Parameters<typeof appendLedgerEntry>[0]>();
});

/** A top-up of 5000 and an order of 3000 of buyer 1, and the ones that get no entry. */
async function insertCauses(): Promise<Causes> {
    return {
        topup: await insertTopup(5000),
        pendingTopup: await insertTopup(5000, "pending"),
        failedTopup: await insertTopup(5000, "failed"),
        order: await insertOrder(3000),
        rejectedOrder: await insertOrder(3000, "rejected"),
    };
}

const UNKNOWN_ID = "00000000-0000-0000-0000-000000000000";

describe("appendLedgerEntry names the mismatch and writes no row for", () => {
    test.each<[string, (ids: Causes) => NewLedgerEntry, string]>([
        ["another amount of a top-up", (ids) => credit(ids.topup, 5001), "holds 5000 cents, not 5001"],
        ["a smaller amount of an order", (ids) => debit(ids.order, -2999), "holds -3000 cents, not -2999"],
        ["a positive amount of an order", (ids) => debit(ids.order, 3000), "holds -3000 cents, not 3000"],
        [
            "another buyer of a top-up",
            (ids) => credit(ids.topup, 5000, OTHER_BUYER_ID),
            "belongs to buyer 1, not to buyer 2",
        ],
        [
            "another buyer of an order",
            (ids) => debit(ids.order, -3000, OTHER_BUYER_ID),
            "belongs to buyer 1, not to buyer 2",
        ],
        ["a pending top-up", (ids) => credit(ids.pendingTopup, 5000), "it is pending, not confirmed"],
        ["a failed top-up", (ids) => credit(ids.failedTopup, 5000), "it is failed, not confirmed"],
        ["a rejected order", (ids) => debit(ids.rejectedOrder, -3000), "it is rejected, not paid"],
        ["an unknown top-up", () => credit(UNKNOWN_ID, 5000), "there is no such top-up"],
        ["an unknown order", () => debit(UNKNOWN_ID, -3000), "there is no such order"],
    ])("%s", async (_name, make, reason) => {
        const entry = make(await insertCauses());

        // Committed, not rolled back: a written row would stay, and a failed statement would make
        // the transaction reject.
        const result = await sql.begin(async (tx) => await appendLedgerEntry(tx, entry));

        const error = result._unsafeUnwrapErr();
        expect(error.message).toContain("Refusing a ledger entry for");
        expect(error.message).toContain(reason);
        expect(error.cause).toBeUndefined();
        expect(await countEntries()).toBe(0);
    });
});

// Plain SQL, so only the database stands between these statements and the tables.
describe("the database", () => {
    function insertCredit(topupId: string, amountCents: number, buyerId = DEMO_BUYER_ID) {
        return sql /* sql */ `
      insert into ledger_entry (buyer_id, kind, amount_cents, topup_id, source)
      values (${buyerId}, 'topup', ${amountCents}, ${topupId}, 'webhook')
    `;
    }

    function insertDebit(orderId: string, amountCents: number, buyerId = DEMO_BUYER_ID) {
        return sql /* sql */ `
      insert into ledger_entry (buyer_id, kind, amount_cents, order_id)
      values (${buyerId}, 'order_payment', ${amountCents}, ${orderId})
    `;
    }

    test("stores the entries that match their top-up and order", async () => {
        const ids = await insertCauses();

        await insertCredit(ids.topup, 5000);
        await insertDebit(ids.order, -3000);

        expect(await countEntries()).toBe(2);
    });

    test.each<[string, string, (ids: Causes) => PromiseLike<unknown>]>([
        ["another amount of a top-up", TOPUP_MATCH, (ids) => insertCredit(ids.topup, 5001)],
        ["another amount of an order", ORDER_MATCH, (ids) => insertDebit(ids.order, -2999)],
        ["another buyer of a top-up", TOPUP_MATCH, (ids) => insertCredit(ids.topup, 5000, OTHER_BUYER_ID)],
        ["another buyer of an order", ORDER_MATCH, (ids) => insertDebit(ids.order, -3000, OTHER_BUYER_ID)],
        ["a pending top-up", TOPUP_MATCH, (ids) => insertCredit(ids.pendingTopup, 5000)],
        ["a failed top-up", TOPUP_MATCH, (ids) => insertCredit(ids.failedTopup, 5000)],
        ["a rejected order", ORDER_MATCH, (ids) => insertDebit(ids.rejectedOrder, -3000)],
    ])("refuses an entry with %s", async (_name, constraint, insert) => {
        const ids = await insertCauses();

        await expect(insert(ids)).rejects.toMatchObject({
            code: FOREIGN_KEY_VIOLATION,
            constraint_name: constraint,
        });
        expect(await countEntries()).toBe(0);
    });

    test.each<[string, string, (ids: Causes) => PromiseLike<unknown>]>([
        [
            "status of a top-up",
            TOPUP_MATCH,
            (ids) => sql /* sql */ `update topup set status = 'failed' where id = ${ids.topup}`,
        ],
        [
            "amount_cents of a top-up",
            TOPUP_MATCH,
            (ids) => sql /* sql */ `update topup set amount_cents = 5001 where id = ${ids.topup}`,
        ],
        [
            "buyer_id of a top-up",
            TOPUP_MATCH,
            (ids) => sql /* sql */ `update topup set buyer_id = ${OTHER_BUYER_ID} where id = ${ids.topup}`,
        ],
        [
            "status of an order",
            ORDER_MATCH,
            (ids) => sql /* sql */ `update "order" set status = 'rejected' where id = ${ids.order}`,
        ],
        [
            "amount_cents of an order",
            ORDER_MATCH,
            (ids) => sql /* sql */ `update "order" set amount_cents = 3001 where id = ${ids.order}`,
        ],
        [
            "buyer_id of an order",
            ORDER_MATCH,
            (ids) => sql /* sql */ `update "order" set buyer_id = ${OTHER_BUYER_ID} where id = ${ids.order}`,
        ],
    ])("refuses a change of the %s that has an entry", async (_name, constraint, change) => {
        const ids = await insertCauses();
        await insertCredit(ids.topup, 5000);
        await insertDebit(ids.order, -3000);

        await expect(change(ids)).rejects.toMatchObject({
            code: FOREIGN_KEY_VIOLATION,
            constraint_name: constraint,
        });
    });
});

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

interface Causes {
    topup: string;
    pendingTopup: string;
    failedTopup: string;
    order: string;
    rejectedOrder: string;
}
