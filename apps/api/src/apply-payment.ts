// Writes what a payment does to the top-up that it names, and to the ledger. A webhook and
// reconciliation both write through here, so both apply the same checks.
import { okAsync, type ResultAsync } from "neverthrow";
import type { Transaction } from "./db/connection.js";
import { appendLedgerEntry } from "./db/ledger.js";
import { isRecordedElsewhere, lockTopup, updateTopup } from "./db/topups.js";
import { decideTopup, type Decision, type Origin, type PaymentFacts } from "./topup-decision.js";

/**
 * Locks the top-up of the reference, decides, and writes the status, the operator payment and the
 * ledger entry in the transaction of the caller, which must roll it back on an error.
 */
export function applyPayment(
    tx: Transaction,
    origin: Origin,
    reference: string,
    payment: PaymentFacts | undefined,
    now: Date,
): ResultAsync<Applied, Error> {
    return lockTopup(tx, reference).andThen((topup) =>
        (topup && payment ? isRecordedElsewhere(tx, payment.id, topup.id) : okAsync(false)).andThen((elsewhere) => {
            const decision = decideTopup(origin, topup, payment, elsewhere, now);
            const applied: Applied = {
                topupId: topup?.id,
                notCredited: decision.notCredited,
                credited: decision.credit !== undefined,
            };
            if (!topup) return okAsync(applied);
            return updateTopup(tx, topup.id, {
                ...decision.update,
                ...(payment && decision.recordOperationId && { operator_operation_id: payment.id }),
            })
                .andThen(() =>
                    decision.credit
                        ? appendLedgerEntry(tx, {
                              kind: "topup",
                              topupId: topup.id,
                              ...decision.credit,
                              buyerId: topup.buyer_id,
                              amountCents: topup.amount_cents,
                          })
                        : okAsync(undefined),
                )
                .map(() => applied);
        }),
    );
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface Applied {
    /** The top-up of the reference, if there is one. */
    topupId: string | undefined;
    notCredited: Decision["notCredited"];
    credited: boolean;
}
