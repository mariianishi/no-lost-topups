// What the reconciliation section says about the runs, the periodic schedule and a failed run.
import type { Answer } from "./api";
import { formatMoney } from "./money";
import { formatTime } from "./time";

/** Such as `Run at 12:03, 1 recovered: Top-up $50.00`. */
export function runLine({ started_at, recovered }: Run): string {
    const start = `Run at ${formatTime(started_at)}`;
    if (!recovered.length) return `${start}, nothing to recover`;
    const names = recovered.map(({ amount_cents }) => `Top-up ${formatMoney(amount_cents)}`);
    return `${start}, ${recovered.length} recovered: ${names.join(", ")}`;
}

/**
 * The runs of the store that recovered something, newest first, with the run of the button that
 * recovered nothing in its place among them.
 */
export function runLines(listed: Run[], empty: Run | undefined): Run[] {
    if (!empty) return listed;
    // Ids are whole numbers in text, and a newer run has a larger one.
    return [...listed, empty].sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? 1 : -1));
}

/** The label of the periodic switch. */
export function intervalLabel(intervalMs: number): string {
    const seconds = intervalMs / 1000;
    return `Run every ${seconds} ${seconds === 1 ? "second" : "seconds"}`;
}

/** What to tell the buyer about a run that the button did not get. */
export function runProblem(answer: Answer | undefined): string {
    const reasons: Partial<Record<number, string>> = {
        409: "A run is already in progress",
        503: "The payment operator did not answer",
    };
    const reason = reasons[answer?.status ?? 0] ?? "No answer from the store";
    return `${reason}. Press Run reconciliation to try again.`;
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/** The fields of a run of the store that the page shows. */
export interface Run {
    id: string;
    started_at: string;
    recovered: { topup_id: string; amount_cents: number }[];
}

export interface Schedule {
    enabled: boolean;
    interval_ms: number;
}
