// The key that makes a repeated request safe, the same for every endpoint that takes one.
import { type } from "arktype";

// Postgres stores no NUL, and writes every unpaired surrogate as the same character, which would
// make one key out of different ones.
export const idempotencyKey = type("1 <= string <= 200").narrow(
    (key, context) => (key.isWellFormed() && !key.includes("\0")) || context.mustBe("plain text"),
);
