// What the four scenarios share: how one is run, and how it says what it measured.
import type { APIRequestContext } from "@playwright/test";
import config from "./config.js";
import { readCounts, readSafety } from "./database.js";
import type { Counts, Reading, ScenarioResult, Target } from "./report.js";
import { createTally, type Tally } from "./requests.js";

/**
 * Runs the scenario, and returns what it measured, also when it stops midway. With `blocked` it
 * does not run, and is not measured for that reason.
 */
export async function runScenario(
    { title, targets, measure }: Scenario,
    request: APIRequestContext,
    blocked: string | undefined,
): Promise<ScenarioResult> {
    const tally = createTally();
    const readings = new Map<string, Reading>();
    let counts: Counts | undefined;
    let failure = blocked;

    if (failure === undefined) {
        try {
            await measure({
                request,
                tally,
                record: ({ label }, reading) => readings.set(label, reading),
                noteCounts: async () => {
                    counts = await readCounts();
                    const { topups, ledger } = counts;
                    if (topups < config.seed.topups || ledger < config.seed.topups) {
                        throw new Error(`${topups} top-ups and ${ledger} ledger entries are too few`);
                    }
                },
            });
        } catch (error) {
            failure = reasonOf(error);
        }
    }
    // Read also after a failure, which may have left a broken money rule behind.
    const safety = await readSafety().catch((error: unknown) => {
        failure ??= reasonOf(error);
        return { doubleCredits: undefined, negativeBalances: undefined };
    });
    const { serverErrors, unanswered } = tally;
    return { title, counts, targets, readings, safety: { serverErrors, unanswered, ...safety }, failure };
}

export const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface Scenario {
    title: string;
    targets: readonly Target[];
    measure: (context: ScenarioContext) => Promise<void>;
}

export interface ScenarioContext {
    /** Sends to the store API, for the helpers of the end-to-end tests. */
    request: APIRequestContext;
    /** Counts the requests of the scenario. */
    tally: Tally;
    record: (target: Target, reading: Reading) => void;
    /** Called just before the measuring, which needs enough rows in the database. */
    noteCounts: () => Promise<void>;
}
