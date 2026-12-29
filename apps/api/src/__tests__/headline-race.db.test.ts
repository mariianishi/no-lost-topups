// The headline check: a late webhook and a reconciliation run reach the same top-up at once, many
// times over, and it is credited once every time. The row of the top-up is held until both wait for
// it, after random delays, so which of them is first changes from race to race.
import { randomInt } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, afterEach, beforeAll, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import type { Database } from "../db/connection.js";
import { appendLedgerEntry, getBalance } from "../db/ledger.js";
import { resetDatabase } from "../db/reset.js";
import { DEMO_BUYER_ID } from "../db/seed.js";
import { untilWaiting } from "../db/test-support/locks.js";
import { connectAsApp, connectAsOwner } from "../db/test-support/test-database.js";
import { startFakeOperator, type FakeOperator } from "../test-support/fake-operator.js";
import { postRun, postWebhook, RECEIVED, type Answer } from "../test-support/store-requests.js";
import { ledgerRows } from "../webhooks/__tests__/test-support/ledger-rows.js";
import {
    addTopup,
    eventOf,
    lockTopupRow,
    silenceLogger,
    topupOf,
    triedEvents,
} from "../webhooks/test-support/webhook-fixtures.js";

const RACES = 100;
const AMOUNT = 5000;
/** The longest random delay before a path starts, well above what one needs to reach the row. */
const MAX_DELAY_MS = 50;
const HOOK_MS = 30_000;

// The app runs as store_app, and the test reads as it. The owner only empties the tables and holds
// the row.
let sql: Database;
let owner: Database;
let operator: FakeOperator;

/** The held row and the requests of a race, which are ended after a failed one too. */
let release: (() => Promise<void>) | undefined;
let requests: Promise<unknown> | undefined;

beforeAll(async () => {
    sql = await connectAsApp();
    owner = await connectAsOwner();
    operator = await startFakeOperator();
}, HOOK_MS);

beforeEach(async () => {
    (await resetDatabase(owner))._unsafeUnwrap();
    silenceLogger();
}, HOOK_MS);

afterEach(async () => {
    await release?.();
    await requests;
    // No event is still being processed when the next reset empties the tables.
    await triedEvents(sql);
    vi.restoreAllMocks();
}, HOOK_MS);

afterAll(async () => {
    await operator.close();
    (await resetDatabase(owner))._unsafeUnwrap();
    await sql.end();
    await owner.end();
}, HOOK_MS);

const balance = async () => (await getBalance(sql, DEMO_BUYER_ID))._unsafeUnwrap();

const entriesOf = async (topupId: string) => (await ledgerRows(sql)).filter((entry) => entry.topup_id === topupId);

/** How many top-ups have more than one credit, as the database holds them. */
async function doubleCredits(): Promise<number> {
    const [row] = await sql<{ count: number }[]> /* sql */ `
        select count(*)::int as count from (
            select topup_id from ledger_entry where topup_id is not null group by topup_id having count(*) > 1
        ) as credited_twice
    `;
    return row!.count;
}

/** Appends a second entry for a credited top-up, and fails with what the database refuses it with. */
function creditAgain(topupId: string): Promise<unknown> {
    return sql.begin(async (tx) => {
        const appended = await appendLedgerEntry(tx, {
            kind: "topup",
            topupId,
            source: "webhook",
            buyerId: DEMO_BUYER_ID,
            amountCents: AMOUNT,
        });
        if (appended.isErr()) throw appended.error;
        // Rolled back, so an accepted entry is not counted as a double credit of the race.
        throw new Error("a second entry was accepted");
    });
}

const afterRandomDelay = async (send: () => Promise<Answer>) => {
    await sleep(randomInt(MAX_DELAY_MS));
    return send();
};

/** Races the two paths on a new paid top-up, and returns both answers. */
async function race() {
    const topup = await addTopup(sql, { amount_cents: AMOUNT });
    operator.pay(topup);
    const event = eventOf(topup);

    release = await lockTopupRow(owner, topup.id);
    const both = Promise.all([
        afterRandomDelay(() => postWebhook(sql, event)),
        afterRandomDelay(() => postRun(sql, operator.url)),
    ]);
    requests = both;
    await untilWaiting(owner, 2);
    await release();
    const [webhook, run] = await both;
    return { topup, event, webhook, run };
}

const TITLE = `${RACES} races of a webhook and a reconciliation run give one credit each`;

test(TITLE, { timeout: 120_000 }, async ({ signal }) => {
    const wins = { webhook: 0, reconciliation: 0 };
    let races = 0;
    // Runs also when the test fails or runs out of time, so the line is always printed.
    onTestFinished(async () => {
        process.stdout.write(`headline race: ${races} runs, ${await doubleCredits()} double credits\n`);
    }, HOOK_MS);

    while (races < RACES) {
        // Set when the test runs out of time, which does not stop this function by itself.
        signal.throwIfAborted();
        const before = await balance();

        const { topup, event, webhook, run } = await race();

        races += 1;
        const which = `race ${races}`;
        const handled = (await triedEvents(sql)).find((row) => row.event_id === event.event_id);
        expect(webhook, which).toEqual(RECEIVED);
        expect(run.status, which).toBe(201);
        expect(handled, which).toMatchObject({ processing_state: "processed", attempts: 0 });
        expect(await topupOf(sql, topup.id), which).toMatchObject({ status: "confirmed", status_reason: null });
        const entries = await entriesOf(topup.id);
        expect(entries, which).toMatchObject([{ amount_cents: AMOUNT }]);
        expect((await balance()) - before, which).toBe(AMOUNT);
        const winner = entries[0]!.source === "webhook" ? "webhook" : "reconciliation";
        expect(run.body, which).toMatchObject({ recovered_count: winner === "reconciliation" ? 1 : 0 });
        await expect(creditAgain(topup.id), which).rejects.toThrow(/duplicate key.*"ledger_entry_topup_id_key"/);
        wins[winner] += 1;
    }

    expect(wins.webhook, "races that the webhook won").toBeGreaterThan(0);
    expect(wins.reconciliation, "races that the reconciliation won").toBeGreaterThan(0);
});
