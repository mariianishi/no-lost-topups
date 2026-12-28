// The call that creates the payment of a top-up at the operator.
import { logger } from "@no-lost-topups/shared/logger";
import { type } from "arktype";
import { err, ok, ResultAsync, type Result } from "neverthrow";
import config from "./config.js";
import { toError } from "./db/errors.js";

/** What the store reads of the operator's answer. The rest of the payment decides nothing here. */
const operatorPayment = type({ id: "string >= 1", reference: "string" });

/** A timeout, a network error or a 5xx answer may pass. Any other answer would come again. */
const isWorthRetrying = ({ status }: Failure) => status === undefined || status >= 500;

/** fetch says only "fetch failed", and keeps what went wrong as the cause. */
function noAnswer(error: unknown): Failure {
    const { message, cause } = toError(error);
    return { reason: cause instanceof Error ? `${message}: ${cause.message}` : message };
}

/** The id of the payment in a successful answer. */
function paymentId(status: number, body: string, reference: string): Result<string, Failure> {
    let data: unknown;
    try {
        data = JSON.parse(body);
    } catch {
        return err({ status, reason: "the body is not JSON" });
    }
    const payment = operatorPayment(data);
    if (payment instanceof type.errors) return err({ status, reason: "the body is not a payment" });
    if (payment.reference !== reference) {
        return err({ status, reason: "the payment has another reference" });
    }
    return ok(payment.id);
}

async function attemptPayment(url: string, order: PaymentOrder, timeoutMs: number): Promise<Result<string, Failure>> {
    try {
        const response = await fetch(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(order),
            // A redirect is not an answer of the operator, and following it could end in a 2xx.
            redirect: "manual",
            // Also ends the reading of the body.
            signal: AbortSignal.timeout(timeoutMs),
        });
        // 201 for a new payment, and 200 for one that an earlier attempt made.
        if (response.status !== 200 && response.status !== 201) {
            await response.body?.cancel();
            return err({ status: response.status });
        }
        return paymentId(response.status, await response.text(), order.reference);
    } catch (error) {
        return err(noAnswer(error));
    }
}

/** Creates the payment at the operator, and returns its id. Each failed attempt is logged. */
export function createOperatorPayment(
    operatorUrl: string,
    order: PaymentOrder,
    timeoutMs: number = config.operator.callTimeoutMs,
): ResultAsync<string, "operator_unavailable"> {
    const url = `${operatorUrl.replace(/\/$/, "")}${config.operator.paymentsPath}`;
    const attempts = async (): Promise<Result<string, "operator_unavailable">> => {
        for (let attempt = 1; attempt <= config.operator.callAttempts; attempt += 1) {
            const result = await attemptPayment(url, order, timeoutMs);
            if (result.isOk()) return ok(result.value);
            logger.warn("operator call failed", { topup_id: order.reference, attempt, ...result.error });
            if (!isWorthRetrying(result.error)) break;
        }
        return err("operator_unavailable");
    };
    return new ResultAsync(attempts());
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface PaymentOrder {
    /** The id of the top-up. The operator makes one payment for it, however often it is asked. */
    reference: string;
    amount_cents: number;
}

/** Why one attempt made no payment: the status of the answer, or why there was none. */
type Failure = { status: number; reason?: string } | { status?: never; reason: string };
