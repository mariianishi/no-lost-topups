import { describe, expect, test } from "vitest";
import { intervalLabel, runLine, runLines, runProblem, type Run } from "../reconciliation";

// Built from local time, as the page shows it.
const STARTED = new Date(2026, 0, 2, 12, 3).toISOString();

const run = (id: string, ...amounts: number[]): Run => ({
    id,
    started_at: STARTED,
    recovered: amounts.map((amount_cents, index) => ({ topup_id: `${id}-${index}`, amount_cents })),
});

describe("the text of a run line", () => {
    test("names the start of the run and what it recovered", () => {
        expect(runLine(run("1", 5000))).toBe("Run at 12:03, 1 recovered: Top-up $50.00");
    });

    test("names each recovered top-up", () => {
        expect(runLine(run("1", 5000, 2050))).toBe("Run at 12:03, 2 recovered: Top-up $50.00, Top-up $20.50");
    });

    test("says that there was nothing to recover", () => {
        expect(runLine(run("1"))).toBe("Run at 12:03, nothing to recover");
    });
});

describe("the run lines", () => {
    test("have an empty run of the button in its place among the runs of the store, newest first", () => {
        const listed = [run("11", 5000), run("9", 5000)];

        expect(runLines(listed, run("10")).map(({ id }) => id)).toEqual(["11", "10", "9"]);
        expect(runLines(listed, run("12")).map(({ id }) => id)).toEqual(["12", "11", "9"]);
    });

    test("are those of the store when the button made no empty run", () => {
        const listed = [run("2", 5000)];

        expect(runLines(listed, undefined)).toEqual(listed);
    });
});

test.each([
    [30_000, "Run every 30 seconds"],
    [1_000, "Run every 1 second"],
    [1_500, "Run every 1.5 seconds"],
])("an interval of %i ms is named %s", (intervalMs, label) => {
    expect(intervalLabel(intervalMs)).toBe(label);
});

test.each([
    [409, "A run is already in progress. Press Run reconciliation to try again."],
    [503, "The payment operator did not answer. Press Run reconciliation to try again."],
    [500, "No answer from the store. Press Run reconciliation to try again."],
    [undefined, "No answer from the store. Press Run reconciliation to try again."],
])("a run answered with %s says why it failed", (status, message) => {
    expect(runProblem(status === undefined ? undefined : { status })).toBe(message);
});
