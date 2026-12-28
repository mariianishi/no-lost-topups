// What the mock operator accepts: one schema for each request body and query string.
import { type } from "arktype";
import { err, ok, ResultAsync, type Result } from "neverthrow";
import { decodeCursor } from "./payments/store.js";

// The store keeps an amount as a Postgres integer, so no larger one can be a top-up.
const amountCents = type("1 <= number.integer <= 2147483647");

export const createPaymentBody = type({
    reference: "string >= 1",
    amount_cents: amountCents,
});

/** How the operator treats the payments made from now on. */
export const scenarioBody = type({
    // A misspelled field is refused, and does not silently get the default.
    "+": "reject",
    scenario: "'deliver' | 'delay' | 'drop' | 'fail'",
    // How long the delay scenario waits before it sends.
    delay_seconds: "0 <= number.integer <= 3600 = 5",
});

/** What a test control changes in a payment: at least one of these, and nothing else. */
export const changePaymentBody = type({
    "+": "reject",
    "status?": "'processing' | 'succeeded' | 'failed'",
    "amount_cents?": amountCents,
    "currency?": /^[A-Z]{3}$/,
}).narrow((changes, context) => Object.keys(changes).length > 0 || context.mustBe("a change"));

// With a time zone, because a time without one would be read in the zone of this machine.
const timestamp = type(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/).to(
    "string.date.iso.parse",
);

export const listPaymentsQuery = type({
    "reference?": "string >= 1",
    "since?": timestamp,
    "limit?": type("string.integer.parse").to("1 <= number.integer <= 100"),
    "cursor?": type("string").pipe((cursor, context) =>
        decodeCursor(cursor).match(
            (position) => position,
            () => context.error("a cursor of this operator"),
        ),
    ),
});

export function validate<T>(schema: (data: unknown) => T | type.errors, data: unknown): Result<T, "invalid_request"> {
    const checked = schema(data);
    return checked instanceof type.errors ? err("invalid_request") : ok(checked);
}

/** Validates the JSON body of a request. A body that is not JSON is refused like a wrong one. */
export function validateJson<T>(
    schema: (data: unknown) => T | type.errors,
    body: Promise<unknown>,
): ResultAsync<T, "invalid_request"> {
    return ResultAsync.fromPromise(body, () => "invalid_request" as const).andThen((data) => validate(schema, data));
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type ScenarioSetting = typeof scenarioBody.infer;
