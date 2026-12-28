// The periodic job: a run after each interval while it is switched on. It is one timer of this
// process, set only when no run of the job is running, so its own runs never overlap.
import { logger } from "@no-lost-topups/shared/logger";
import { toError } from "../db/errors.js";
import { runReconciliation, type ReconciliationOptions } from "./run.js";

/** One periodic run. It never rejects, so the job goes on whatever happens in it. */
async function periodicRun(options: ReconciliationOptions): Promise<void> {
    try {
        const run = await runReconciliation(options, "periodic");
        // The run logs its own failure, and a refused one makes no run.
        if (run.isErr() && run.error === "reconciliation_in_progress") {
            logger.info("reconciliation run skipped", { trigger: "periodic", reason: run.error });
        }
    } catch (error) {
        logger.error("reconciliation job failed", { reason: toError(error).message });
    }
}

/** A job that is switched off. */
export function createReconciliationJob(options: ReconciliationOptions, intervalMs: number): ReconciliationJob {
    let enabled = false;
    let timer: NodeJS.Timeout | undefined;
    let running: Promise<void> | undefined;

    const wait = () => {
        timer = setTimeout(() => {
            running = periodicRun(options).then(() => {
                running = undefined;
                if (enabled) wait();
            });
        }, intervalMs);
    };

    const setEnabled = (next: boolean) => {
        // Switching on while on would postpone the next run.
        if (next === enabled) return;
        enabled = next;
        if (!enabled) clearTimeout(timer);
        // A running run sets the next timer when it ends.
        else if (!running) wait();
    };

    return {
        schedule: () => ({ enabled, interval_ms: intervalMs }),
        setEnabled,
        stop: async () => {
            setEnabled(false);
            await running;
        },
    };
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface ReconciliationJob {
    /** Whether the job is on, and how long it waits, as the API answers it. */
    schedule: () => Schedule;
    /** Switching off cancels the next run, and does not wait for a running one. */
    setEnabled: (enabled: boolean) => void;
    /** Switches off, and waits for a running run. */
    stop: () => Promise<void>;
}

export interface Schedule {
    enabled: boolean;
    interval_ms: number;
}
