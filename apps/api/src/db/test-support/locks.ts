// For tests only. The build leaves this directory out.
import { expect, vi } from "vitest";
import type { Database, Transaction } from "../connection.js";

/** Takes a lock in a transaction of its own, and keeps it until the returned function is called. */
export async function holdLock(
    sql: Database,
    take: (tx: Transaction) => PromiseLike<unknown>,
): Promise<() => Promise<void>> {
    const locked = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    const transaction = sql.begin(async (tx) => {
        await take(tx);
        locked.resolve();
        await released.promise;
    });
    // A lock that cannot be taken fails the transaction, which would else be waited for forever.
    await Promise.race([locked.promise, transaction]);
    return async () => {
        released.resolve();
        await transaction;
    };
}

/** How many sessions of the test database wait for a lock that another one holds. */
export async function waitingSessions(sql: Database): Promise<number> {
    const [row] = await sql<{ count: number }[]> /* sql */ `
        select count(*)::int as count from pg_stat_activity
        where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0
    `;
    return row!.count;
}

/** Waits until this many sessions wait for a lock, well within the lock timeout of the app. */
export async function untilWaiting(sql: Database, count: number): Promise<void> {
    await vi.waitFor(async () => expect(await waitingSessions(sql), "sessions waiting for a lock").toBe(count), {
        timeout: 1_500,
        interval: 5,
    });
}
