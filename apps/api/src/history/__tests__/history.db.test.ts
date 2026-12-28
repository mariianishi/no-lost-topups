import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "../../app.js";
import type { Database, Transaction } from "../../db/connection.js";
import { appendLedgerEntry } from "../../db/ledger.js";
import { resetDatabase } from "../../db/reset.js";
import { APP_ROLE } from "../../db/roles.js";
import { DEMO_BUYER_ID } from "../../db/seed.js";
import { connectAsApp, connectAsOwner } from "../../db/test-support/test-database.js";
import { addTopup, logged, SETTINGS, silenceLogger } from "../../webhooks/test-support/webhook-fixtures.js";

// The app runs as store_app. The owner empties the tables, sets the creation times, holds a table
// and revokes what makes a read fail.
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
    await owner /* sql */ `grant select on topup to ${owner(APP_ROLE)}`;
});

afterAll(async () => {
    (await resetDatabase(owner))._unsafeUnwrap();
    await sql.end();
    await owner.end();
});

/** Sends GET /history to an app of its own. */
async function get(query = "") {
    // The history calls no operator.
    const app = createApp({ database: sql, operatorUrl: "http://127.0.0.1:1", webhook: SETTINGS });
    const response = await app.request(`/history${query}`);
    const answer: unknown = await response.json().catch(() => undefined);
    return { status: response.status, body: answer as History };
}

const aString: unknown = expect.any(String);
const aNumber: unknown = expect.any(Number);

/** The answer of a page after the cursor, or of the first page. */
async function pageAfter(cursor?: string | null): Promise<History> {
    const response = await get(cursor ? `?cursor=${cursor}` : "");
    expect(response.status).toBe(200);
    return response.body;
}

const idsOf = (history: History) => history.operations.map(({ id }) => id);

/**
 * Adds a pending top-up or a rejected order, neither with a ledger entry, created so long before a
 * fixed time. The age is in microseconds, which a JavaScript date cannot hold.
 */
async function addAged(table: "topup" | "order", ageMicroseconds: number, id: string = randomUUID()): Promise<string> {
    const createdAt = owner /* sql */ `
        timestamptz '2026-01-01 12:00:00Z' - ${ageMicroseconds}::int * interval '1 microsecond'
    `;
    if (table === "topup") {
        await owner /* sql */ `
            insert into topup (id, buyer_id, amount_cents, idempotency_key, created_at)
            values (${id}, ${DEMO_BUYER_ID}, 5000, ${randomUUID()}, ${createdAt})
        `;
    } else {
        await owner /* sql */ `
            insert into "order" (id, buyer_id, catalog_item_id, amount_cents, status, idempotency_key, created_at)
            values (${id}, ${DEMO_BUYER_ID}, 'phone-case', 3000, 'rejected', ${randomUUID()}, ${createdAt})
        `;
    }
    return id;
}

const SECOND = 1_000_000;

// Three ids of operations with one creation time, in the order that the history lists them.
const TIED = [
    "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
];

/**
 * Adds 45 operations of both kinds and returns their ids, newest first. Places 20 to 22 have one
 * creation time, and places 39 to 42 are 1 microsecond apart.
 */
async function addMixed(): Promise<string[]> {
    const ids: string[] = [];
    for (let place = 1; place <= 45; place++) {
        let age = place * SECOND;
        if (place >= 20 && place <= 22) age = 20 * SECOND;
        if (place >= 39 && place <= 42) age = 39 * SECOND + (place - 39);
        const id = place >= 20 && place <= 22 ? TIED[place - 20] : undefined;
        ids.push(await addAged(place % 2 === 0 ? "order" : "topup", age, id));
    }
    return ids;
}

/** Adds so many top-ups, one second apart. */
async function addMany(count: number): Promise<void> {
    for (let place = 1; place <= count; place++) await addAged("topup", place * SECOND);
}

/** Adds a paid order of a phone case with its ledger entry. */
async function addPaidOrder(buyerId: number): Promise<string> {
    return sql.begin(async (tx) => {
        const [order] = await tx<{ id: string }[]> /* sql */ `
            insert into "order" (buyer_id, catalog_item_id, amount_cents, status, idempotency_key)
            values (${buyerId}, 'phone-case', 3000, 'paid', ${randomUUID()})
            returning id
        `;
        const entry = await appendLedgerEntry(tx, {
            kind: "order_payment",
            orderId: order!.id,
            buyerId,
            amountCents: -3000,
        });
        entry._unsafeUnwrap();
        return order!.id;
    });
}

/** Adds a confirmed top-up of 5000, credited as a reconciliation run would do it. */
async function addRecoveredTopup(): Promise<string> {
    const [run] = await sql<{ id: string }[]> /* sql */ `
        insert into reconciliation_run (trigger) values ('manual') returning id
    `;
    return sql.begin(async (tx) => {
        const id = await insertConfirmed(tx);
        const entry = await appendLedgerEntry(tx, {
            kind: "topup",
            topupId: id,
            source: "reconciliation",
            reconciliationRunId: run!.id,
            buyerId: DEMO_BUYER_ID,
            amountCents: 5000,
        });
        entry._unsafeUnwrap();
        return id;
    });
}

/** Inserts a confirmed top-up of 5000, whose ledger entry the caller adds. */
async function insertConfirmed(tx: Transaction): Promise<string> {
    const [topup] = await tx<{ id: string }[]> /* sql */ `
        insert into topup (buyer_id, amount_cents, status, idempotency_key)
        values (${DEMO_BUYER_ID}, 5000, 'confirmed', ${randomUUID()})
        returning id
    `;
    return topup!.id;
}

/** How many sessions of the test database wait for a lock that another one holds. */
async function waitingSessions(): Promise<number> {
    const [row] = await owner<{ count: number }[]> /* sql */ `
        select count(*)::int as count from pg_stat_activity
        where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0
    `;
    return row!.count;
}

describe("the operations and the balance", () => {
    test("an empty history has a balance of 0 and no next page", async () => {
        expect(await get()).toEqual({ status: 200, body: { balance_cents: 0, operations: [], next_cursor: null } });
    });

    test("each operation has its effect, reason and recovered tag, and only the buyer's are listed", async () => {
        const recovered = await addRecoveredTopup();
        const webhook = await addTopup(sql, { status: "confirmed" });
        const mismatched = await addTopup(sql, { status_reason: "amount_mismatch" });
        const paid = await addPaidOrder(DEMO_BUYER_ID);
        await owner /* sql */ `insert into buyer (id) values (2)`;
        await addTopup(sql, { buyer_id: 2, status: "confirmed", amount_cents: 20_000 });
        await addPaidOrder(2);

        const response = await get();

        const operation = (changes: Partial<Operation>) => ({
            id: aString,
            type: "topup",
            item_name: null,
            amount_cents: 5000,
            status: "confirmed",
            reason: null,
            balance_effect_cents: 5000,
            recovered: false,
            created_at: aString,
            ...changes,
        });
        expect(response).toEqual({
            status: 200,
            body: {
                balance_cents: 7000,
                operations: [
                    operation({
                        id: paid,
                        type: "order",
                        item_name: "Phone case",
                        amount_cents: 3000,
                        status: "paid",
                        balance_effect_cents: -3000,
                    }),
                    operation({
                        id: mismatched.id,
                        status: "pending",
                        reason: "amount_mismatch",
                        balance_effect_cents: 0,
                    }),
                    operation({ id: webhook.id }),
                    operation({ id: recovered, recovered: true }),
                ],
                next_cursor: null,
            },
        });
        expect(logged("info", "history read")).toEqual([{ count: 4, duration_ms: aNumber }]);
    });

    test("the balance and the page are read in one snapshot", async () => {
        const locked = Promise.withResolvers<void>();
        const released = Promise.withResolvers<void>();
        // Holds the orders, so the request waits after it has read the balance, and then commits a
        // credit that it must not see.
        const writer = owner.begin(async (tx) => {
            await tx /* sql */ `lock table "order" in access exclusive mode`;
            locked.resolve();
            await released.promise;
            const id = await insertConfirmed(tx);
            const entry = await appendLedgerEntry(tx, {
                kind: "topup",
                topupId: id,
                source: "webhook",
                buyerId: DEMO_BUYER_ID,
                amountCents: 5000,
            });
            entry._unsafeUnwrap();
        });
        await locked.promise;
        const response = get();
        try {
            // Well within the lock timeout of the app.
            await vi.waitFor(async () => expect(await waitingSessions()).toBe(1), { timeout: 1_500, interval: 20 });
        } finally {
            released.resolve();
            await writer;
        }

        expect(await response).toEqual({ status: 200, body: { balance_cents: 0, operations: [], next_cursor: null } });
        expect(await pageAfter()).toMatchObject({ balance_cents: 5000, operations: [{ balance_effect_cents: 5000 }] });
    });
});

describe("the pages", () => {
    test("following next_cursor lists each operation once, newest first", async () => {
        const ids = await addMixed();
        // The three tied ones count once, so the times 1 microsecond apart were saved as such.
        const [times] = await owner<{ count: number }[]> /* sql */ `
            select count(distinct created_at)::int as count
            from (select created_at from topup union all select created_at from "order") as operation
        `;
        expect(times!.count).toBe(43);

        const first = await pageAfter();
        const second = await pageAfter(first.next_cursor);
        const third = await pageAfter(second.next_cursor);

        expect([first, second, third].map((page) => page.operations.length)).toEqual([20, 20, 5]);
        expect([first, second, third].flatMap(idsOf)).toEqual(ids);
        expect(third.next_cursor).toBeNull();
    });

    test("an operation added after page 1 leaves page 2 unchanged", async () => {
        await addMixed();
        const first = await pageAfter();
        const second = await pageAfter(first.next_cursor);

        const added = await addAged("order", -SECOND);

        expect(await pageAfter(first.next_cursor)).toEqual(second);
        expect(idsOf(await pageAfter())[0]).toBe(added);
    });

    test("20 operations are one page, and the 21st is on the second", async () => {
        await addMany(20);

        const full = await pageAfter();

        expect(full.operations).toHaveLength(20);
        expect(full.next_cursor).toBeNull();

        const oldest = await addAged("order", 21 * SECOND);
        const first = await pageAfter();
        const second = await pageAfter(first.next_cursor);

        expect(first.operations).toHaveLength(20);
        expect(idsOf(second)).toEqual([oldest]);
        expect(second.next_cursor).toBeNull();
    });

    test("the page size cannot be asked for", async () => {
        await addMany(45);

        const response = await get("?limit=1000");

        expect(response.status).toBe(200);
        expect(response.body.operations).toHaveLength(20);
    });
});

describe("what is refused", () => {
    const decode = (cursor: string) => Buffer.from(cursor, "base64url").toString();
    const encode = (text: string) => Buffer.from(text).toString("base64url");

    test.each<[string, (cursor: string) => string]>([
        ["a cursor that was never returned", () => "abc"],
        ["an empty cursor", () => ""],
        ["a returned cursor cut in half", (cursor) => cursor.slice(0, cursor.length / 2)],
        [
            "a cursor with a day that does not exist",
            (cursor) => encode(decode(cursor).replace(/\d{4}-\d{2}-\d{2}/, "2026-02-30")),
        ],
        ["a cursor with an id that is no UUID", (cursor) => encode(decode(cursor).replace(/[0-9a-f-]{36}/, "abc"))],
    ])("%s gets 400", async (_name, change) => {
        await addMany(21);
        const cursor = (await pageAfter()).next_cursor!;
        // What the changed cursors are made of is the encoding of the endpoint.
        expect(encode(decode(cursor))).toBe(cursor);
        const changed = change(cursor);
        expect(changed).not.toBe(cursor);

        const response = await get(`?cursor=${changed}`);

        expect(response).toEqual({ status: 400, body: { error: "invalid_request" } });
        expect(logged("warn", "history request failed")).toEqual([{ error: "invalid_request", duration_ms: aNumber }]);
    });
});

describe("when the database fails", () => {
    test("a read that is refused gets 500, and works again after the grant is back", async () => {
        await addTopup(sql);
        await owner /* sql */ `revoke select on topup from ${owner(APP_ROLE)}`;

        const response = await get();

        expect(response).toEqual({ status: 500, body: { error: "internal_error" } });
        expect(logged("error", "history request failed")).toEqual([
            { error: "internal_error", reason: aString, duration_ms: aNumber },
        ]);
        await owner /* sql */ `grant select on topup to ${owner(APP_ROLE)}`;
        expect((await get()).status).toBe(200);
    });
});

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

interface Operation {
    id: string;
    type: string;
    item_name: string | null;
    amount_cents: number;
    status: string;
    reason: string | null;
    balance_effect_cents: number;
    recovered: boolean;
    created_at: string;
}

interface History {
    balance_cents: number;
    operations: Operation[];
    next_cursor: string | null;
}
