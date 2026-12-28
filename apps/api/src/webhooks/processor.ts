// Picks up the saved events that the receiver did not process: the ones left from before a start,
// and the ones whose next attempt is due.
import { logger } from "@no-lost-topups/shared/logger";
import config from "../config.js";
import { readDueEventIds } from "../db/webhook-events.js";
import { processEvent, type ProcessingOptions } from "./process-event.js";

/** Processes one batch of the due events, one after the other. It never rejects. */
export async function sweepEvents(options: ProcessingOptions): Promise<void> {
    const { database, now = () => new Date() } = options;

    await readDueEventIds(database, now(), config.webhook.sweepBatchSize).match(
        async (ids) => {
            for (const id of ids) await processEvent(options, id);
        },
        ({ message }) => {
            logger.error("webhook sweep failed", { reason: message });
            return Promise.resolve();
        },
    );
}

/**
 * Sweeps at once, and then again each time the interval has passed after the end of a sweep, so two
 * never overlap. The returned function stops it, and waits for a running sweep.
 */
export function startEventProcessor(options: ProcessingOptions): () => Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    let stopped = false;
    let sweeping: Promise<void>;

    const sweep = () => {
        sweeping = sweepEvents(options).then(() => {
            if (!stopped) timer = setTimeout(sweep, options.webhook.sweepIntervalMs);
        });
    };
    sweep();

    return async () => {
        stopped = true;
        clearTimeout(timer);
        await sweeping;
    };
}
