import { describe, expect, test } from "vitest";
import { decideTopup, type KnownTopup, type Origin, type PaymentFacts } from "../topup-decision.js";

const NOW = new Date("2026-01-02T12:00:00.000Z");
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 60 * 60 * 1000);

const topup: KnownTopup = {
    status: "pending",
    amount_cents: 5000,
    operator_operation_id: null,
    created_at: hoursAgo(1),
};
const failed: KnownTopup = { ...topup, status: "failed", created_at: hoursAgo(23) };
const payment = { id: "payment-1", status: "succeeded", amount_cents: 5000, currency: "USD" } as const;

const RECONCILIATION: Origin = { source: "reconciliation", reconciliationRunId: "7" };

test.each<[string, Origin]>([
    ["webhook", { source: "webhook" }],
    ["reconciliation", RECONCILIATION],
])("a credit of a %s names where it came from", (_name, origin) => {
    expect(decideTopup(origin, topup, payment, false, NOW)).toEqual({
        update: { status: "confirmed", status_reason: null },
        credit: origin,
        recordOperationId: true,
    });
});

describe("a failed top-up", () => {
    test("is upgraded by a reconciliation within 24 hours, for a matching succeeded payment", () => {
        expect(decideTopup(RECONCILIATION, failed, payment, false, NOW)).toEqual({
            update: { status: "confirmed", status_reason: null },
            credit: RECONCILIATION,
            recordOperationId: true,
        });
    });

    test("is never upgraded by a webhook", () => {
        expect(decideTopup({ source: "webhook" }, failed, payment, false, NOW)).toEqual({
            notCredited: "topup_failed",
        });
    });

    test("is final for a reconciliation too, once it is older than 24 hours", () => {
        const old = { ...failed, created_at: hoursAgo(25) };

        expect(decideTopup(RECONCILIATION, old, payment, false, NOW)).toEqual({ notCredited: "topup_failed" });
    });

    test.each<[string, PaymentFacts | undefined, string]>([
        ["with another amount", { ...payment, amount_cents: 6000 }, "amount_mismatch"],
        ["in another currency", { ...payment, currency: "EUR" }, "currency_mismatch"],
        ["that is still processing", { ...payment, status: "processing" }, "processing"],
        ["that failed", { ...payment, status: "failed" }, "operator_declined"],
        ["that the operator does not have", undefined, "not_found"],
    ])("stays as it is under a reconciliation for a payment %s", (_name, facts, reason) => {
        expect(decideTopup(RECONCILIATION, failed, facts, false, NOW)).toEqual({ notCredited: reason });
    });
});

describe("a top-up that the operator has no payment for", () => {
    test("stays pending as not_found", () => {
        expect(decideTopup(RECONCILIATION, topup, undefined, false, NOW)).toEqual({
            update: { status: "pending", status_reason: "not_found" },
            notCredited: "not_found",
        });
    });

    test("stays confirmed when it was confirmed already", () => {
        const confirmed: KnownTopup = { ...topup, status: "confirmed" };

        expect(decideTopup(RECONCILIATION, confirmed, undefined, false, NOW)).toEqual({
            notCredited: "topup_confirmed",
        });
    });
});
