import { expect, test } from "vitest";
import { buildReport, isWithin, p95, p95Reading, type Reading, type Safety, type ScenarioResult } from "../report.js";

const TARGET = { label: "page", target: "p95 < 100 ms" };
const CLEAN: Safety = { serverErrors: 0, unanswered: 0, doubleCredits: 0, negativeBalances: 0 };

/** A scenario whose one target is read as given, and met unless the reading says otherwise. */
function scenario(safety: Partial<Safety> = {}, reading: Reading = { measured: "fast", met: true }): ScenarioResult {
    return {
        title: "history",
        counts: { topups: 100_000, ledger: 100_001 },
        targets: [TARGET],
        readings: new Map([[TARGET.label, reading]]),
        safety: { ...CLEAN, ...safety },
        failure: undefined,
    };
}

const oneToHundred = Array.from({ length: 100 }, (_, index) => index + 1);

test("p95 of the values 1 to 100 is 95, in any order", () => {
    expect(p95(oneToHundred)).toBe(95);
    expect(p95(oneToHundred.toReversed())).toBe(95);
    expect(p95([7])).toBe(7);
    expect(p95([])).toBeUndefined();
});

test("a sample with no answer is the slowest one, and is not left out of the p95", () => {
    const samples = [...oneToHundred.slice(0, 94), ...Array<number>(6).fill(Number.POSITIVE_INFINITY)];

    expect(p95Reading(samples, { under: 100 })).toEqual({ measured: "p95 no answer, 100 samples", met: false });
});

test("a value inside its limit is MET and one over it is MISSED", () => {
    expect(isWithin(200, { atMost: 200 })).toBe(true);
    expect(isWithin(200.1, { atMost: 200 })).toBe(false);
    expect(isWithin(299.9, { under: 300 })).toBe(true);
    expect(isWithin(300, { under: 300 })).toBe(false);

    const report = buildReport(
        [],
        [scenario({}, p95Reading([99], { under: 100 })), scenario({}, p95Reading([101], { under: 100 }))],
    );
    expect(report.text).toContain("  page: p95 99.0 ms, 1 samples | target p95 < 100 ms | MET\n");
    expect(report.text).toContain("  page: p95 101.0 ms, 1 samples | target p95 < 100 ms | MISSED\n");
});

test("the report names the rows of a scenario, and ends with how many targets are met", () => {
    const report = buildReport(["seeding: done"], [scenario()]);

    expect(report.text.split("\n")).toEqual([
        "load report",
        "seeding: done",
        "",
        "history, with 100000 top-ups and 100001 ledger entries",
        "  page: fast | target p95 < 100 ms | MET",
        "  safety: 0 5xx, 0 unanswered, 0 double credits, 0 negative balances | target all 0 | MET",
        "",
        "load: 2 of 2 targets met",
    ]);
    expect(report.failures).toEqual([]);
});

test.each([
    [{ serverErrors: 1 }, "1 5xx, 0 unanswered, 0 double credits, 0 negative balances"],
    [{ unanswered: 1 }, "0 5xx, 1 unanswered, 0 double credits, 0 negative balances"],
    [{ doubleCredits: 1 }, "0 5xx, 0 unanswered, 1 double credits, 0 negative balances"],
    [{ negativeBalances: 1 }, "0 5xx, 0 unanswered, 0 double credits, 1 negative balances"],
])("a scenario with %o is MISSED on its safety line", (safety, counted) => {
    const report = buildReport([], [scenario(safety)]);

    expect(report.text).toContain(`  safety: ${counted} | target all 0 | MISSED`);
    expect(report.text).toContain("load: 1 of 2 targets met");
});

test("a double credit or a negative balance fails the run", () => {
    expect(buildReport([], [scenario({ doubleCredits: 1 })]).failures).toEqual(["history: double credits 1"]);
    expect(buildReport([], [scenario({ negativeBalances: 2 })]).failures).toEqual(["history: negative balances 2"]);
    expect(buildReport([], [scenario({ doubleCredits: undefined })]).failures).toEqual([
        "history: double credits unknown",
    ]);
});

test("a missed target, a 5xx or a request with no answer alone does not fail the run", () => {
    const missed = scenario({ serverErrors: 1, unanswered: 1 }, { measured: "slow", met: false });

    expect(buildReport([], [missed]).failures).toEqual([]);
});

test("a target with no sample is never MET, whatever its limit", () => {
    expect(isWithin(p95([]), { under: Number.POSITIVE_INFINITY })).toBe(false);
    expect(isWithin(undefined, { atMost: Number.POSITIVE_INFINITY })).toBe(false);
    expect(p95Reading([], { under: 100 })).toEqual({ measured: "p95 no sample, 0 samples", met: false });
});

test("a scenario that stopped before a target prints it as MISSED, and fails the run", () => {
    const stopped = { ...scenario(), counts: undefined, readings: new Map(), failure: "the stack is down" };

    const report = buildReport([], [stopped]);

    expect(report.text).toContain("history, with an unknown number of rows");
    expect(report.text).toContain("  page: not measured | target p95 < 100 ms | MISSED");
    expect(report.text).toContain("  could not be measured: the stack is down");
    expect(report.text.endsWith("load: 1 of 2 targets met")).toBe(true);
    expect(report.failures).toEqual(["history: could not be measured"]);
});
