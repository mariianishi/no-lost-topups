import { expect, test } from "vitest";
import { decideTopup, type KnownTopup, type Origin } from "../topup-decision.js";

const topup: KnownTopup = { status: "pending", amount_cents: 5000, operator_operation_id: null };
const payment = { id: "payment-1", status: "succeeded", amount_cents: 5000, currency: "USD" } as const;

test.each<[string, Origin]>([
    ["webhook", { source: "webhook" }],
    ["reconciliation", { source: "reconciliation", reconciliationRunId: "7" }],
])("a credit of a %s names where it came from", (_name, origin) => {
    expect(decideTopup(origin, topup, payment, false)).toEqual({
        update: { status: "confirmed", status_reason: null },
        credit: origin,
        recordOperationId: true,
    });
});

test("a webhook never upgrades a failed top-up", () => {
    expect(decideTopup({ source: "webhook" }, { ...topup, status: "failed" }, payment, false)).toEqual({
        notCredited: "topup_failed",
    });
});
