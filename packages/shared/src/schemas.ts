// The values that mean the same in every app: the fields of a payment, which the operator writes
// and the store reads. Each app builds the schemas of its own requests from these.
import { scope } from "arktype";

export const paymentFields = scope({
    // The store keeps an amount as a Postgres integer, so no larger one can be a top-up.
    amountCents: "1 <= number.integer <= 2147483647",
    reference: "string >= 1",
    currency: /^[A-Z]{3}$/,
    status: "'processing' | 'succeeded' | 'failed'",
}).export();

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type PaymentStatus = typeof paymentFields.status.infer;
