// The statements on the reconciliation_run table, and the lock that lets one run happen at a time.
import { ResultAsync } from "neverthrow";
import type { Database, Transaction } from "./connection.js";
import { wrapError } from "./errors.js";

const LOCK = "no-lost-topups:reconciliation";

/**
 * Runs the work while this caller holds the lock of a run, or returns undefined without running it
 * when another holds the lock. The lock is of the session of a connection that is reserved for it,
 * so no transaction is open while the work runs. The work must not reject.
 */
export function withRunLock<T>(database: Database, work: () => PromiseLike<T>): ResultAsync<T | undefined, Error> {
    const run = async () => {
        const connection = await database.reserve();
        try {
            const [row] = await connection<{ locked: boolean }[]> /* sql */ `
        select pg_try_advisory_lock(hashtext(${LOCK})) as locked
      `;
            if (!row!.locked) return undefined;
            try {
                return await work();
            } finally {
                await connection /* sql */ `select pg_advisory_unlock(hashtext(${LOCK}))`;
            }
        } finally {
            connection.release();
        }
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot lock the reconciliation"));
}

/** Adds a run that starts now, and returns its id. */
export function addRun(sql: Database, trigger: Trigger): ResultAsync<string, Error> {
    const run = async () => {
        const [added] = await sql<{ id: string }[]> /* sql */ `
      insert into reconciliation_run (trigger) values (${trigger}) returning id
    `;
        return added!.id;
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot add the reconciliation run"));
}

/** Counts one more top-up as recovered by the run, in the transaction of its credit. */
export function countRecovered(tx: Transaction, runId: string): ResultAsync<void, Error> {
    const run = async () => {
        await tx /* sql */ `
      update reconciliation_run set recovered_count = recovered_count + 1 where id = ${runId}
    `;
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot count the recovered top-up"));
}

/** Marks the run successful, which is what sets its end. */
export function finishRun(sql: Database, runId: string): ResultAsync<void, Error> {
    const run = async () => {
        await sql /* sql */ `update reconciliation_run set finished_at = now() where id = ${runId}`;
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot finish the reconciliation run"));
}

/** The start of the last successful run, if there is one. */
export function readLastSuccessfulStart(sql: Database): ResultAsync<Date | undefined, Error> {
    const run = async () => {
        const [last] = await sql<{ started_at: Date }[]> /* sql */ `
      select started_at from reconciliation_run where finished_at is not null order by id desc limit 1
    `;
        return last?.started_at;
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot read the last reconciliation run"));
}

/**
 * At most `limit` runs, newest first, with what each recovered. With `id` only that run. Otherwise
 * `before` keeps only the runs older than the one with that id, and `recoveredOnly` only the runs
 * that recovered something. One statement, so the count of a run and its entries agree also while it
 * is running.
 */
export function readRuns(sql: Database, { id, before, recoveredOnly, limit }: RunsQuery): ResultAsync<Run[], Error> {
    const which = id
        ? sql /* sql */ `where id = ${id}`
        : sql /* sql */ `
        where true
          ${before ? sql /* sql */ `and id < ${before}` : sql /* sql */ ``}
          ${recoveredOnly ? sql /* sql */ `and recovered_count > ${0}` : sql /* sql */ ``}
      `;
    const run = async () => {
        const rows = await sql<Run[]> /* sql */ `
      select run.id, run.trigger, run.started_at, run.finished_at, run.recovered_count,
        coalesce(
          jsonb_agg(
            jsonb_build_object('topup_id', entry.topup_id, 'amount_cents', entry.amount_cents) order by entry.id
          ) filter (where entry.id is not null),
          '[]'
        ) as recovered
      from (select * from reconciliation_run ${which} order by id desc limit ${limit}) as run
      left join ledger_entry as entry on entry.reconciliation_run_id = run.id
      group by run.id, run.trigger, run.started_at, run.finished_at, run.recovered_count
      order by run.id desc
    `;
        return [...rows];
    };
    return ResultAsync.fromPromise(run(), wrapError("Cannot read the reconciliation runs"));
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/** What started a run. */
export type Trigger = "manual" | "periodic";

/** Which runs to read. */
export interface RunsQuery {
    id?: string;
    before?: string | undefined;
    recoveredOnly?: boolean;
    limit: number;
}

/** A run as the store shows it. */
export interface Run {
    id: string;
    trigger: Trigger;
    started_at: Date;
    /** Null for a run that is running or that failed. */
    finished_at: Date | null;
    recovered_count: number;
    recovered: { topup_id: string; amount_cents: number }[];
}
