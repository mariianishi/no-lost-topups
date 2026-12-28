// The check of the header Operator-Signature: t=<Unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">.
import { createHmac, timingSafeEqual } from "node:crypto";
import { err, ok, type Result } from "neverthrow";
import type { WebhookSettings } from "../config.js";

const HEADER = /^t=(\d+),v1=([0-9a-f]{64})$/;

/** Whether the header signs exactly these bytes with the shared secret, at a time close to now. */
export function checkSignature(
    header: string | undefined,
    body: Buffer,
    { secret, toleranceSeconds }: WebhookSettings,
    now: Date,
): Result<void, SignatureFailure> {
    if (!header) return err("missing_signature");
    const [, timestamp, signature] = HEADER.exec(header) ?? [];
    if (timestamp === undefined || signature === undefined) return err("malformed_signature");

    const expected = createHmac("sha256", secret).update(`${timestamp}.`).update(body).digest();
    // Takes the same time wherever the two differ, so the time of an answer tells nothing.
    if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) return err("wrong_signature");

    const age = Math.floor(now.getTime() / 1000) - Number(timestamp);
    return Math.abs(age) <= toleranceSeconds ? ok() : err("stale_timestamp");
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type SignatureFailure = "missing_signature" | "malformed_signature" | "wrong_signature" | "stale_timestamp";
