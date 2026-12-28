// What the store reads of the body of a webhook. A field that it does not know is ignored.
import { paymentFields } from "@no-lost-topups/shared/schemas";
import { type } from "arktype";
import { err, ok, Result } from "neverthrow";
import { isTopupId } from "../db/topups.js";

// An id is stored in an indexed column, which takes no NUL and no long value, and writes every
// unpaired surrogate as the same character.
const id = type("1 <= string <= 200").narrow(
    (text, context) => (text.isWellFormed() && !text.includes("\0")) || context.mustBe("plain text"),
);

const identified = type({ event_id: id });
const referring = type({ payment: { reference: "string" } });

const webhookEvent = type({
    event_id: id,
    payment: {
        id,
        reference: paymentFields.reference,
        amount_cents: paymentFields.amountCents,
        currency: paymentFields.currency,
        status: paymentFields.status,
    },
});

const parseJson = Result.fromThrowable(
    (text: string): unknown => JSON.parse(text),
    () => "the body is not JSON",
);

/** The id of the event, which a body can have without being a readable event. */
export function readEventId(payload: string): string | undefined {
    const body = identified(parseJson(payload).unwrapOr(undefined));
    return body instanceof type.errors ? undefined : body.event_id;
}

/** The id of the top-up that a body names, if it names one, readable event or not. */
export function readTopupId(payload: string): string | undefined {
    const body = referring(parseJson(payload).unwrapOr(undefined));
    if (body instanceof type.errors) return undefined;
    return isTopupId(body.payment.reference) ? body.payment.reference : undefined;
}

/** The event of a body, or why it is none. The reason holds nothing of what was sent. */
export function readEvent(payload: string): Result<WebhookEvent, string> {
    return parseJson(payload).andThen((data) => {
        const event = webhookEvent(data);
        if (!(event instanceof type.errors)) return ok(event);
        const fields = new Set(event.map((error) => error.path.join(".") || "the body"));
        return err(`unreadable: ${[...fields].join(", ")}`);
    });
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type WebhookEvent = typeof webhookEvent.infer;
