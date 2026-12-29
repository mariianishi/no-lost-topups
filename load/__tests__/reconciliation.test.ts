import { expect, test } from "vitest";
import { buildReport } from "../report.js";
import { duringRunReading, reconciliation } from "../scenarios/reconciliation.js";

/** The 201 answer of an order that took this long. */
const answer = (ms: number, status = "paid") => ({ status: 201, body: JSON.stringify({ status }), ms });

test.each([
    { idleMs: 20, duringMs: 30, met: true },
    { idleMs: 3, duringMs: 10, met: true },
    { idleMs: 3, duringMs: 20, met: false },
])("payments of $idleMs ms idle and $duringMs ms during the run: met is $met", ({ idleMs, duringMs, met }) => {
    expect(duringRunReading([answer(idleMs)], [answer(duringMs)]).met).toBe(met);
});

test("a payment that was not paid makes the target MISSED, however fast it was", () => {
    expect(duringRunReading([answer(3)], [answer(3, "rejected")])).toMatchObject({ met: false });
    expect(duringRunReading([answer(3, "rejected")], [answer(3)])).toMatchObject({ met: false });
});

test("the report line of the payments during the run names both limits", () => {
    const label = "payment during the run";
    const report = buildReport(
        [],
        [
            {
                title: reconciliation.title,
                counts: undefined,
                targets: reconciliation.targets,
                readings: new Map([[label, duringRunReading([answer(3)], [answer(10)])]]),
                safety: { serverErrors: 0, unanswered: 0, doubleCredits: 0, negativeBalances: 0 },
                failure: undefined,
            },
        ],
    );

    expect(report.text).toContain(
        `  ${label}: during p95 10.0 ms, 1 samples, idle p95 3.0 ms, 1 samples, 2 of 2 paid`
            + " | target p95 < 2 x idle p95 or < 20 ms | MET\n",
    );
});
