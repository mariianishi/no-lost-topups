// What the operator says about a payment, held against the top-up it names. The one place that
// chooses a status or a credit, for a webhook and for reconciliation alike. The cases are in
// docs/decisions/operator-and-reconciliation.md.
import type { PaymentStatus } from "@no-lost-topups/shared/schemas";
import config from "./config.js";
import type { Topup } from "./db/topups.js";

/**
 * Decides what the payment does to the top-up with its reference. A payment that is recorded on
 * another top-up says nothing about this one. Without a payment the operator has no record of the
 * top-up, which only reconciliation can find out.
 */
export function decideTopup(
    origin: Origin,
    topup: KnownTopup | undefined,
    payment: PaymentFacts | undefined,
    recordedElsewhere: boolean,
    now: Date,
): Decision {
    if (!topup) return { notCredited: "no_topup" };
    const recorded = topup.operator_operation_id;
    if (payment && (recordedElsewhere || (recorded !== null && recorded !== payment.id))) {
        return { notCredited: "other_payment" };
    }
    // A confirmed top-up never changes.
    if (topup.status === "confirmed") return { notCredited: "topup_confirmed" };
    if (topup.status === "pending") return decideUnconfirmed(origin, topup, payment);

    // Only reconciliation may upgrade a failed one, and only while it is new.
    const age = now.getTime() - topup.created_at.getTime();
    if (origin.source !== "reconciliation" || age > config.reconciliation.failedRecheckMs) {
        return { notCredited: "topup_failed" };
    }
    const decision = decideUnconfirmed(origin, topup, payment);
    // It changes only when it is credited.
    return decision.credit ? decision : { notCredited: decision.notCredited! };
}

/** What the payment does to a top-up that can still be credited. */
function decideUnconfirmed(origin: Origin, topup: KnownTopup, payment: PaymentFacts | undefined): Decision {
    if (!payment) return { update: { status: "pending", status_reason: "not_found" }, notCredited: "not_found" };
    const recordOperationId = topup.operator_operation_id === null;
    const stays = (reason: "amount_mismatch" | "currency_mismatch"): Decision => ({
        update: { status: "pending", status_reason: reason },
        notCredited: reason,
        recordOperationId,
    });

    if (payment.status === "processing") return { notCredited: "processing", recordOperationId };
    if (payment.status === "failed") {
        return {
            update: { status: "failed", status_reason: "operator_declined" },
            notCredited: "operator_declined",
            recordOperationId,
        };
    }
    // The currency first, because an amount in another one says nothing.
    if (payment.currency !== config.currency) return stays("currency_mismatch");
    if (payment.amount_cents !== topup.amount_cents) return stays("amount_mismatch");
    return { update: { status: "confirmed", status_reason: null }, credit: origin, recordOperationId };
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/** How the store learned of the payment, as the ledger entry of a credit names it. */
export type Origin = { source: "webhook" } | { source: "reconciliation"; reconciliationRunId: string };

export type KnownTopup = Pick<Topup, "status" | "amount_cents" | "operator_operation_id" | "created_at">;

export interface PaymentFacts {
    /** The id that the operator gave the payment. */
    id: string;
    status: PaymentStatus;
    amount_cents: number;
    currency: string;
}

export interface Decision {
    /** The new status and reason. Without it both stay as they are. */
    update?: Pick<Topup, "status" | "status_reason">;
    /** Set when the top-up is to be credited, with the origin that its ledger entry names. */
    credit?: Origin;
    /** Why the payment does not credit the top-up. */
    notCredited?:
        | "no_topup"
        | "other_payment"
        | "topup_confirmed"
        | "topup_failed"
        | "not_found"
        | "processing"
        | "operator_declined"
        | "amount_mismatch"
        | "currency_mismatch";
    /** Whether the id of the payment is to be recorded on the top-up, which has none. */
    recordOperationId?: boolean;
}
