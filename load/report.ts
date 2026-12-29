// What the load check prints, and what makes it fail: the percentile, the verdict of each target,
// and the counts that every scenario requires to be zero.

/** The nearest-rank 95th percentile of the samples, and nothing without one. */
export function p95(samples: readonly number[]): number | undefined {
    const sorted = samples.toSorted((a, b) => a - b);
    return sorted[Math.ceil((sorted.length * 95) / 100) - 1];
}

/** Whether the value is inside its limit. Without a value it never is. */
export function isWithin(value: number | undefined, limit: Limit): boolean {
    if (value === undefined) return false;
    return "under" in limit ? value < limit.under : value <= limit.atMost;
}

/** A duration in milliseconds. A request that got no answer counts as one that took for ever. */
export function formatMs(value: number | undefined): string {
    if (value === undefined) return "no sample";
    return Number.isFinite(value) ? `${value.toFixed(1)} ms` : "no answer";
}

/** The limit as the report writes it, such as "<= 200 ms". */
export function formatLimit(limit: Limit): string {
    return "under" in limit ? `< ${limit.under} ms` : `<= ${limit.atMost} ms`;
}

/** The p95 of the samples against its limit, with how many samples it is of. */
export function p95Reading(samples: readonly number[], limit: Limit): Reading {
    const value = p95(samples);
    return { measured: `p95 ${formatMs(value)}, ${samples.length} samples`, met: isWithin(value, limit) };
}

const isZero = ({ serverErrors, unanswered, doubleCredits, negativeBalances }: Safety) =>
    serverErrors === 0 && unanswered === 0 && doubleCredits === 0 && negativeBalances === 0;

function safetyLine(safety: Safety): Line {
    const { serverErrors, unanswered, doubleCredits = "unknown", negativeBalances = "unknown" } = safety;
    return {
        label: "safety",
        measured:
            `${serverErrors} 5xx, ${unanswered} unanswered, ${doubleCredits} double credits, `
            + `${negativeBalances} negative balances`,
        target: "all 0",
        met: isZero(safety),
    };
}

/** The lines of a scenario: one for each of its targets, measured or not, and its safety line. */
function linesOf({ targets, readings, safety }: ScenarioResult): Line[] {
    const lines = targets.map(({ label, target }) => ({
        label,
        target,
        ...(readings.get(label) ?? { measured: "not measured", met: false }),
    }));
    return [...lines, safetyLine(safety)];
}

/** Why the scenario makes the command fail. A missed target alone does not. */
function failuresOf({ title, targets, readings, safety, failure }: ScenarioResult): string[] {
    const failures: string[] = [];
    if (failure !== undefined || targets.some(({ label }) => !readings.has(label))) {
        failures.push(`${title}: could not be measured`);
    }
    if (safety.doubleCredits !== 0) failures.push(`${title}: double credits ${safety.doubleCredits ?? "unknown"}`);
    if (safety.negativeBalances !== 0) {
        failures.push(`${title}: negative balances ${safety.negativeBalances ?? "unknown"}`);
    }
    return failures;
}

/** The report of the scenarios, whose last line counts the targets that are met. */
export function buildReport(header: readonly string[], scenarios: readonly ScenarioResult[]): Report {
    const text = ["load report", ...header];
    let met = 0;
    let all = 0;
    for (const scenario of scenarios) {
        const { title, counts, failure } = scenario;
        const size = counts
            ? `${counts.topups} top-ups and ${counts.ledger} ledger entries`
            : "an unknown number of rows";
        text.push("", `${title}, with ${size}`);
        for (const line of linesOf(scenario)) {
            text.push(`  ${line.label}: ${line.measured} | target ${line.target} | ${line.met ? "MET" : "MISSED"}`);
            all += 1;
            if (line.met) met += 1;
        }
        if (failure !== undefined) text.push(`  could not be measured: ${failure}`);
    }
    text.push("", `load: ${met} of ${all} targets met`);
    return { text: text.join("\n"), failures: scenarios.flatMap(failuresOf) };
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/** A value is inside `under` when it is smaller, and inside `atMost` when it is not larger. */
export type Limit = { under: number } | { atMost: number };

export interface Reading {
    measured: string;
    met: boolean;
}

export interface Target {
    label: string;
    /** As the report writes it. */
    target: string;
}

/** What every scenario requires to be zero. A count that could not be read is undefined. */
export interface Safety {
    serverErrors: number;
    unanswered: number;
    doubleCredits: number | undefined;
    negativeBalances: number | undefined;
}

export interface Counts {
    topups: number;
    ledger: number;
}

export interface ScenarioResult {
    title: string;
    /** How many rows the scenario was measured with. */
    counts: Counts | undefined;
    targets: readonly Target[];
    /** By the label of the target. */
    readings: ReadonlyMap<string, Reading>;
    safety: Safety;
    /** Why the scenario stopped before its end. */
    failure: string | undefined;
}

export interface Report {
    text: string;
    /** Why the command fails, and empty when it does not. */
    failures: string[];
}

interface Line extends Target, Reading {}
