// The settings of the mock operator: the ones fixed in code, and the ones read from its environment.
import { type } from "arktype";
import { err, ok, Result, safeTry } from "neverthrow";
import { validate } from "./schemas.js";

const config = {
    port: 3001,
    defaultPageSize: 50,
    /** The scenario of a new operator, and after a reset. */
    defaultScenario: { scenario: "deliver", delay_seconds: 5 },
    webhook: {
        defaultTimeoutMs: 5_000,
        defaultRetryDelaysMs: [2_000, 10_000, 30_000],
    },
} as const;

export default config;

// 2147483647 is the longest delay of a timer in Node, which fires a longer one after 1 ms.
const timeout = type("string.integer.parse").to("1 <= number.integer <= 2147483647");
const delay = type("string.integer.parse").to("0 <= number.integer <= 2147483647");

// The errors name the variable and never its value, which may be a secret.
const invalid = (name: string, expected: string) => new Error(`${name} must be ${expected}`);

function required(env: NodeJS.ProcessEnv, name: string): Result<string, Error> {
    const value = env[name];
    return value ? ok(value) : err(new Error(`${name} is not set, see .env.example`));
}

function webhookUrl(env: NodeJS.ProcessEnv): Result<string, Error> {
    return required(env, "WEBHOOK_URL").andThen((text) => {
        const url = URL.parse(text);
        // fetch refuses a URL with a user or a password, so no webhook could be sent to one.
        return (url?.protocol === "http:" || url?.protocol === "https:") && !url.username && !url.password
            ? ok(text)
            : err(invalid("WEBHOOK_URL", "an http or https URL without a user or password"));
    });
}

// An unset variable and an empty one both mean the default.
function timeoutMs(env: NodeJS.ProcessEnv): Result<number, Error> {
    const text = env.WEBHOOK_TIMEOUT_MS;
    if (!text) return ok(config.webhook.defaultTimeoutMs);
    return validate(timeout, text).mapErr(() =>
        invalid("WEBHOOK_TIMEOUT_MS", "a number of milliseconds from 1 to 2147483647"),
    );
}

function retryDelaysMs(env: NodeJS.ProcessEnv): Result<number[], Error> {
    const text = env.WEBHOOK_RETRY_DELAYS_MS;
    if (!text) return ok([...config.webhook.defaultRetryDelaysMs]);
    return Result.combine(text.split(",").map((part) => validate(delay, part))).mapErr(() =>
        invalid("WEBHOOK_RETRY_DELAYS_MS", "numbers of milliseconds with commas between them"),
    );
}

/** Whether the test-only controls are on. Only "true" switches them on. */
export function testControlsSetting(env: NodeJS.ProcessEnv): Result<boolean, Error> {
    const text = env.OPERATOR_TEST_CONTROLS;
    if (!text || text === "false") return ok(false);
    return text === "true" ? ok(true) : err(invalid("OPERATOR_TEST_CONTROLS", "true or false"));
}

export function webhookSettings(env: NodeJS.ProcessEnv): Result<WebhookSettings, Error> {
    return safeTry(function* () {
        return ok({
            url: yield* webhookUrl(env),
            secret: yield* required(env, "WEBHOOK_SECRET"),
            timeoutMs: yield* timeoutMs(env),
            retryDelaysMs: yield* retryDelaysMs(env),
        });
    });
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface WebhookSettings {
    /** Where the store receives webhooks. */
    url: string;
    /** Shared with the store, which checks the signatures with it. */
    secret: string;
    /** How long one attempt waits for an answer. */
    timeoutMs: number;
    /** The wait before each retry, so their number is the number of retries. */
    retryDelaysMs: number[];
}
