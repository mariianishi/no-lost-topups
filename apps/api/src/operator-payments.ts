// The calls to the operator about payments: the one that creates the payment of a top-up, and the
// ones that reconciliation looks payments up with.
import { logger } from "@no-lost-topups/shared/logger";
import { paymentFields } from "@no-lost-topups/shared/schemas";
import { type } from "arktype";
import { err, ok, ResultAsync, type Result } from "neverthrow";
import config from "./config.js";
import { toError } from "./db/errors.js";

/** What the store reads of a created payment. The rest of it decides nothing there. */
const operatorPayment = type({ id: "string >= 1", reference: "string" });

// An id is stored in an indexed column, as the id of the payment of a webhook is.
const paymentId = type("1 <= string <= 200").narrow(
    (text, context) => (text.isWellFormed() && !text.includes("\0")) || context.mustBe("plain text"),
);

/** What the store reads of a payment that it looks up, to decide on its top-up. */
const lookedUpPayment = type({
    id: paymentId,
    reference: "string",
    amount_cents: paymentFields.amountCents,
    currency: paymentFields.currency,
    status: paymentFields.status,
});

/** What the store reads of a payment of the list, to find the ones with no top-up. */
const listedPayment = type({ id: paymentId, reference: "string" });

const referring = type({ reference: "string" });

// Each payment is checked on its own, so one that the store cannot read does not hide the others.
const paymentPage = type({ payments: "unknown[]", next_cursor: "string | null" });

const paymentsUrl = (operatorUrl: string) => `${operatorUrl.replace(/\/$/, "")}${config.operator.paymentsPath}`;

/** A timeout, a network error or a 5xx answer may pass. Any other answer would come again. */
const isWorthRetrying = ({ status }: Failure) => status === undefined || status >= 500;

/** fetch says only "fetch failed", and keeps what went wrong as the cause. */
function noAnswer(error: unknown): Failure {
    const { message, cause } = toError(error);
    return { reason: cause instanceof Error ? `${message}: ${cause.message}` : message };
}

/** The JSON of a successful answer, checked by the schema. */
function readBody<T>(
    status: number,
    body: string,
    schema: (data: unknown) => T | type.errors,
    expected: string,
): Result<T, Failure> {
    let data: unknown;
    try {
        data = JSON.parse(body);
    } catch {
        return err({ status, reason: "the body is not JSON" });
    }
    const checked = schema(data);
    return checked instanceof type.errors ? err({ status, reason: `the body is not ${expected}` }) : ok(checked);
}

async function attemptCall<T>({ url, init, statuses, read }: Call<T>, timeoutMs: number): Promise<Result<T, Failure>> {
    try {
        const response = await fetch(url, {
            ...init,
            // A redirect is not an answer of the operator, and following it could end in a 2xx.
            redirect: "manual",
            // Also ends the reading of the body.
            signal: AbortSignal.timeout(timeoutMs),
        });
        if (!statuses.includes(response.status)) {
            await response.body?.cancel();
            return err({ status: response.status });
        }
        return read(response.status, await response.text());
    } catch (error) {
        return err(noAnswer(error));
    }
}

/** Calls the operator until an attempt succeeds or is not worth another. Each failed one is logged. */
function callOperator<T>(
    call: Call<T>,
    timeoutMs: number,
    logFields: Record<string, string>,
): ResultAsync<T, "operator_unavailable"> {
    const attempts = async (): Promise<Result<T, "operator_unavailable">> => {
        for (let attempt = 1; attempt <= config.operator.callAttempts; attempt += 1) {
            const result = await attemptCall(call, timeoutMs);
            if (result.isOk()) return ok(result.value);
            logger.warn("operator call failed", { ...logFields, attempt, ...result.error });
            if (!isWorthRetrying(result.error)) break;
        }
        return err("operator_unavailable");
    };
    return new ResultAsync(attempts());
}

/** Creates the payment at the operator, and returns its id. */
export function createOperatorPayment(
    operatorUrl: string,
    order: PaymentOrder,
    timeoutMs: number = config.operator.callTimeoutMs,
): ResultAsync<string, "operator_unavailable"> {
    const call: Call<string> = {
        url: paymentsUrl(operatorUrl),
        init: { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(order) },
        // 201 for a new payment, and 200 for one that an earlier attempt made.
        statuses: [200, 201],
        read: (status, body) =>
            readBody(status, body, operatorPayment, "a payment").andThen((payment) =>
                payment.reference === order.reference
                    ? ok(payment.id)
                    : err({ status, reason: "the payment has another reference" }),
            ),
    };
    return callOperator(call, timeoutMs, { topup_id: order.reference });
}

/** Looks up the one payment that the operator has for the top-up, if it has one. */
export function findOperatorPayment(
    operatorUrl: string,
    reference: string,
    timeoutMs: number = config.operator.callTimeoutMs,
): ResultAsync<Lookup, "operator_unavailable"> {
    const call: Call<Lookup> = {
        url: `${paymentsUrl(operatorUrl)}?${new URLSearchParams({ reference }).toString()}`,
        statuses: [200],
        read: (status, body) =>
            readBody(status, body, paymentPage, "a list of payments").andThen(({ payments }) => {
                const [first] = payments;
                if (first === undefined) return ok<Lookup>({ state: "not_found" });
                const named = referring(first);
                if (named instanceof type.errors || named.reference !== reference) {
                    return err({ status, reason: "the payment has another reference" });
                }
                const payment = lookedUpPayment(first);
                return ok<Lookup>(
                    payment instanceof type.errors ? { state: "unreadable" } : { state: "found", payment },
                );
            }),
    };
    return callOperator(call, timeoutMs, { topup_id: reference });
}

/**
 * One page of the payments of the operator, oldest first, created at `since` or later, or of all of
 * them without it. A payment that cannot be read is undefined.
 */
export function listOperatorPayments(
    operatorUrl: string,
    { since, cursor }: { since: Date | undefined; cursor: string | undefined },
    timeoutMs: number = config.operator.callTimeoutMs,
): ResultAsync<PaymentPage, "operator_unavailable"> {
    const query = new URLSearchParams({
        limit: String(config.reconciliation.operatorPageSize),
        ...(since && { since: since.toISOString() }),
        ...(cursor !== undefined && { cursor }),
    });
    const call: Call<PaymentPage> = {
        url: `${paymentsUrl(operatorUrl)}?${query.toString()}`,
        statuses: [200],
        read: (status, body) =>
            readBody(status, body, paymentPage, "a list of payments").map(({ payments, next_cursor }) => ({
                payments: payments.map((entry) => {
                    const payment = listedPayment(entry);
                    return payment instanceof type.errors ? undefined : payment;
                }),
                nextCursor: next_cursor ?? undefined,
            })),
    };
    return callOperator(call, timeoutMs, {});
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface PaymentOrder {
    /** The id of the top-up. The operator makes one payment for it, however often it is asked. */
    reference: string;
    amount_cents: number;
}

/** What the operator has for a reference. */
export type Lookup =
    | { state: "found"; payment: typeof lookedUpPayment.infer }
    | { state: "not_found" }
    /** It has a payment that the store cannot read. */
    | { state: "unreadable" };

export interface PaymentPage {
    payments: (typeof listedPayment.infer | undefined)[];
    /** For the next page, and undefined on the last one. */
    nextCursor: string | undefined;
}

/** One request to the operator, and how its answer is read. */
interface Call<T> {
    url: string;
    init?: RequestInit;
    /** The statuses of a successful answer. */
    statuses: number[];
    read: (status: number, body: string) => Result<T, Failure>;
}

/** Why one attempt failed: the status of the answer, or why there was none. */
type Failure = { status: number; reason?: string } | { status?: never; reason: string };
