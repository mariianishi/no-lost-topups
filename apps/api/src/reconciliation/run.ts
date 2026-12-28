// A reconciliation run: asks the operator about every top-up that can still be credited, writes what
// it says, and then looks for payments that have no top-up. No transaction or row lock is open
// while the operator is called.
import { logger } from "@no-lost-topups/shared/logger";
import { err, ok, okAsync, ResultAsync, safeTry, type Result } from "neverthrow";
import { applyPayment, type Applied } from "../apply-payment.js";
import config from "../config.js";
import type { Database } from "../db/connection.js";
import { toError } from "../db/errors.js";
import {
    addRun,
    countRecovered,
    finishRun,
    readLastSuccessfulStart,
    readRuns,
    withRunLock,
    type Run,
    type Trigger,
} from "../db/reconciliation.js";
import { isTopupId, readExistingTopupIds, readTopupIdsToCheck } from "../db/topups.js";
import { findOperatorPayment, listOperatorPayments } from "../operator-payments.js";
import type { PaymentFacts } from "../topup-decision.js";

const databaseFailed = ({ message }: Error): Failure => ({ error: "internal_error", reason: message });

const operatorFailed = (error: "operator_unavailable"): Failure => ({ error });

/** A line for a payment or top-up that the run did not credit. */
const notCredited = (fields: Record<string, string>) => {
    logger.warn("reconciliation not credited", fields);
};

/** Writes what the payment does to the top-up, and counts a credit, in one transaction. */
function applyInRun(
    database: Database,
    runId: string,
    topupId: string,
    payment: PaymentFacts | undefined,
    now: Date,
): ResultAsync<Applied, Error> {
    const origin = { source: "reconciliation", reconciliationRunId: runId } as const;
    const transaction = database.begin(async (tx) => {
        const applied = await applyPayment(tx, origin, topupId, payment, now).andThen((applied) =>
            (applied.credited ? countRecovered(tx, runId) : okAsync(undefined)).map(() => applied),
        );
        // A throw is what rolls the transaction back.
        if (applied.isErr()) throw applied.error;
        return applied.value;
    });
    return ResultAsync.fromPromise(transaction, toError);
}

function checkTopup(
    { database, operatorUrl, operatorTimeoutMs, now = () => new Date() }: ReconciliationOptions,
    runId: string,
    topupId: string,
    progress: Progress,
): ResultAsync<void, Failure> {
    const fields = { run_id: runId, topup_id: topupId };
    return findOperatorPayment(operatorUrl, topupId, operatorTimeoutMs)
        .mapErr(operatorFailed)
        .andThen((lookup) => {
            if (lookup.state === "unreadable") {
                notCredited({ ...fields, reason: "unreadable_payment" });
                return okAsync(undefined);
            }
            const payment = lookup.state === "found" ? lookup.payment : undefined;
            return applyInRun(database, runId, topupId, payment, now())
                .mapErr(databaseFailed)
                .map((applied) => {
                    if (applied.credited) progress.recovered += 1;
                    if (applied.notCredited) {
                        notCredited({
                            ...fields,
                            ...(payment && { payment_id: payment.id }),
                            reason: applied.notCredited,
                        });
                    }
                });
        });
}

/** Every pending top-up and every new failed one, a batch at a time, oldest first. */
function checkTopups(options: ReconciliationOptions, runId: string, progress: Progress): ResultAsync<void, Failure> {
    const { database, now = () => new Date() } = options;
    const failedSince = new Date(now().getTime() - config.reconciliation.failedRecheckMs);
    const limit = config.reconciliation.topupBatchSize;

    return safeTry(async function* () {
        let after: string | undefined;
        do {
            const ids = yield* readTopupIdsToCheck(database, { failedSince, after, limit }).mapErr(databaseFailed);
            for (const id of ids) {
                yield* checkTopup(options, runId, id, progress);
                progress.checked += 1;
            }
            after = ids.length === limit ? ids.at(-1) : undefined;
        } while (after !== undefined);
        return ok();
    });
}

/** Logs the payments of the operator, since the given time, that have no top-up of the store. */
function findUnknownPayments(
    { database, operatorUrl, operatorTimeoutMs }: ReconciliationOptions,
    runId: string,
    since: Date | undefined,
    progress: Progress,
): ResultAsync<void, Failure> {
    return safeTry(async function* () {
        let cursor: string | undefined;
        do {
            const page = yield* listOperatorPayments(operatorUrl, { since, cursor }, operatorTimeoutMs).mapErr(
                operatorFailed,
            );
            const references = page.payments.flatMap((payment) =>
                payment && isTopupId(payment.reference) ? [payment.reference.toLowerCase()] : [],
            );
            const known = yield* readExistingTopupIds(database, references).mapErr(databaseFailed);
            for (const payment of page.payments) {
                if (!payment) {
                    notCredited({ run_id: runId, reason: "unreadable_payment" });
                } else if (!known.has(payment.reference.toLowerCase())) {
                    const { id, reference } = payment;
                    notCredited({ run_id: runId, payment_id: id, reference, reason: "no_topup" });
                }
            }
            progress.listed += page.payments.length;
            cursor = page.nextCursor;
        } while (cursor !== undefined);
        return ok();
    });
}

/** The run itself, for the holder of the lock. It never rejects. */
async function reconcile(
    options: ReconciliationOptions,
    trigger: Trigger,
    progress: Progress,
): Promise<Result<Run, Failure>> {
    const { database } = options;
    return safeTry(async function* () {
        // Read before this run is added, and only successful runs count.
        const since = yield* readLastSuccessfulStart(database).mapErr(databaseFailed);
        const runId = yield* addRun(database, trigger).mapErr(databaseFailed);
        progress.runId = runId;
        yield* checkTopups(options, runId, progress);
        yield* findUnknownPayments(options, runId, since, progress);
        yield* finishRun(database, runId).mapErr(databaseFailed);
        const [run] = yield* readRuns(database, { id: runId, limit: 1 }).mapErr(databaseFailed);
        return ok(run!);
    });
}

/**
 * Makes one run, unless one is running. A failed run keeps what it has credited, and has no end. The
 * outcome of a run is logged here, whatever started it.
 */
export function runReconciliation(options: ReconciliationOptions, trigger: Trigger): ResultAsync<Run, RunError> {
    const attempt = async (): Promise<Result<Run, RunError>> => {
        const startedAt = performance.now();
        const progress: Progress = { checked: 0, listed: 0, recovered: 0 };
        const locked = await withRunLock(options.database, () => reconcile(options, trigger, progress));
        if (locked.isOk() && locked.value === undefined) return err("reconciliation_in_progress");

        const outcome: Result<Run, Failure> = locked.mapErr(databaseFailed).andThen((result) => result!);
        const fields = () => ({
            ...(progress.runId !== undefined && { run_id: progress.runId }),
            trigger,
            checked: progress.checked,
            listed: progress.listed,
            recovered_count: progress.recovered,
        });
        const duration = () => Math.round(performance.now() - startedAt);
        return outcome
            .map((run) => {
                logger.info("reconciliation run finished", { ...fields(), duration_ms: duration() });
                return run;
            })
            .mapErr(({ error, reason }) => {
                logger.error("reconciliation run failed", {
                    ...fields(),
                    error,
                    ...(reason !== undefined && { reason }),
                    duration_ms: duration(),
                });
                return error;
            });
    };
    return new ResultAsync(attempt());
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface ReconciliationOptions {
    database: Database;
    operatorUrl: string;
    /** How long one attempt of an operator call waits. */
    operatorTimeoutMs?: number;
    /** The clock that says how old a failed top-up is. */
    now?: () => Date;
}

export type RunError = "reconciliation_in_progress" | "operator_unavailable" | "internal_error";

interface Failure {
    error: Exclude<RunError, "reconciliation_in_progress">;
    reason?: string;
}

/** What a run has done so far, for its log line, also when it fails. */
interface Progress {
    runId?: string;
    checked: number;
    listed: number;
    recovered: number;
}
