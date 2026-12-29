// What the load check reads of the demo database, as agent_readonly. It writes nothing there.
import { setTimeout as sleep } from "node:timers/promises";
import { storeRows } from "../e2e/support.js";
import config from "./config.js";
import type { Counts } from "./report.js";

/** The one row of a query, which fails when it takes longer than the limit. */
export async function row<T>(select: string): Promise<T> {
    const answered = new AbortController();
    const tooLate = sleep(config.timeouts.queryMs, undefined, { signal: answered.signal }).then(() => {
        throw new Error(`A query of the database took longer than ${config.timeouts.queryMs / 1000} s`);
    });
    const [found] = await Promise.race([storeRows(select), tooLate]).finally(() => answered.abort());
    return found as T;
}

/** The rows that a fresh reset leaves none of. */
export function writtenRows(): Promise<number> {
    return row<{ written: number }>(/* sql */ `
        select (select count(*) from topup) + (select count(*) from "order")
            + (select count(*) from ledger_entry) + (select count(*) from webhook_event) as written
    `).then(({ written }) => written);
}

export function readCounts(): Promise<Counts> {
    return row<Counts>(/* sql */ `
        select (select count(*) from topup) as topups, (select count(*) from ledger_entry) as ledger
    `);
}

/** Top-ups with two ledger entries, and places in the ledger where a balance is below zero. */
export async function readSafety(): Promise<{ doubleCredits: number; negativeBalances: number }> {
    const { doubled } = await row<{ doubled: number }>(/* sql */ `
        select count(*) as doubled
        from (select topup_id from ledger_entry where topup_id is not null group by topup_id having count(*) > 1) as twice
    `);
    const { negative } = await row<{ negative: number }>(/* sql */ `
        select count(*) as negative
        from (select sum(amount_cents) over (partition by buyer_id order by id) as running from ledger_entry) as ledger
        where running < 0
    `);
    return { doubleCredits: doubled, negativeBalances: negative };
}

export function pendingEvents(): Promise<number> {
    return row<{ pending: number }>(/* sql */ `
        select count(*) as pending from webhook_event where processing_state = 'pending'
    `).then(({ pending }) => pending);
}

/** How often the index was scanned, as far as Postgres has heard of it. */
export function indexScans(index: string): Promise<number> {
    return row<{ scans: number }>(/* sql */ `
        select idx_scan as scans from pg_stat_user_indexes where indexrelname = '${index}'
    `).then(({ scans }) => scans);
}

/** Asks again until the answer is true, and fails after the time limit. */
export async function waitFor(what: string, limitMs: number, isDone: () => Promise<boolean>): Promise<void> {
    const deadline = performance.now() + limitMs;
    while (!(await isDone())) {
        if (performance.now() > deadline) throw new Error(`${what} took longer than ${limitMs / 1000} s`);
        await sleep(200);
    }
}
