import { fileURLToPath } from "node:url";
import { type } from "arktype";
import { err, ok, Result, safeTry } from "neverthrow";
import { parseDatabaseUrl } from "./db/database-url.js";

/** The settings of the API that are fixed in code. The functions below read the others. */
const config = {
    port: 3000,
    /** The one currency of the store. */
    currency: "USD",
    history: {
        /** How many operations one page of the history holds. */
        pageSize: 20,
    },
    webhook: {
        path: "/webhooks",
        signatureHeader: "operator-signature",
        defaultToleranceSeconds: 300,
        defaultMaxAttempts: 5,
        // The delay after each failed attempt. Past the end of the list the last one repeats.
        defaultRetryDelaysMs: [1_000, 5_000, 30_000, 120_000, 600_000],
        defaultSweepIntervalMs: 1_000,
        /** How many due events one sweep reads. */
        sweepBatchSize: 100,
    },
    reconciliation: {
        /** How long after its creation a failed top-up can still be upgraded. */
        failedRecheckMs: 24 * 60 * 60 * 1000,
        /** How many top-ups one read of a run takes. */
        topupBatchSize: 100,
        /** How many payments a run asks the operator for at a time, the most that it gives. */
        operatorPageSize: 100,
        /** How many runs one page of the list holds. */
        pageSize: 20,
        /** How long the periodic job waits after a run, unless the environment says otherwise. */
        defaultIntervalMs: 30_000,
    },
    database: {
        poolSize: 10,
        // A stuck transaction makes the others fail fast instead of piling up.
        lockTimeoutMs: 2_000,
        statementTimeoutMs: 5_000,
        connectTimeoutSeconds: 5,
        // For a database URL that names no port.
        defaultPort: 5432,
    },
    operator: {
        // Where docker-compose.yml publishes the mock operator on the host.
        defaultUrl: "http://127.0.0.1:3001",
        paymentsPath: "/payments",
        resetPath: "/reset",
        callAttempts: 3,
        callTimeoutMs: 2_000,
        resetTimeoutMs: 5_000,
    },
    paths: {
        // The same relative path from the sources and from the build.
        migrationsDirectory: new URL("../migrations/", import.meta.url),
        // The .env file of the repository, which the test setup loads.
        envFile: fileURLToPath(new URL("../../../.env", import.meta.url)),
    },
} as const;

export default config;

// 2147483647 is the longest delay of a timer in Node, and the largest integer of a column.
const positive = type("string.integer.parse").to("1 <= number.integer <= 2147483647");
const delay = type("string.integer.parse").to("0 <= number.integer <= 2147483647");

export function requireVariable(env: NodeJS.ProcessEnv, name: string): Result<string, Error> {
    const value = env[name];
    return value ? ok(value) : err(new Error(`${name} is not set, see .env.example`));
}

/** The URL with another host and port, and the same user, password and database. */
function onServer(url: string, server: string): Result<string, Error> {
    return parseDatabaseUrl(url).andThen(() => {
        const moved = new URL(url);
        moved.host = server;
        // The URL ignores what it cannot take as a host, so the result is read again.
        const read = parseDatabaseUrl(moved.href);
        return read.isOk() && read.value.server === server
            ? ok(moved.href)
            : err(new Error("DATABASE_SERVER must be a host and a port, such as postgres:5432"));
    });
}

/**
 * DATABASE_URL, on the host and port of DATABASE_SERVER when it is set. Inside the Compose network
 * the database server has another address than the one that .env holds, which is for the host.
 */
export function databaseUrl(env: NodeJS.ProcessEnv): Result<string, Error> {
    return requireVariable(env, "DATABASE_URL").andThen((url) =>
        env.DATABASE_SERVER ? onServer(url, env.DATABASE_SERVER) : ok(url),
    );
}

export function operatorUrl(env: NodeJS.ProcessEnv): string {
    return env.OPERATOR_URL || config.operator.defaultUrl;
}

// The errors name the variable and never its value, which may be a secret.
const invalid = (name: string, expected: string) => new Error(`${name} must be ${expected}`);

// An unset variable and an empty one both mean the default.
function positiveNumber(env: NodeJS.ProcessEnv, name: string, unset: number, unit: string): Result<number, Error> {
    const text = env[name];
    if (!text) return ok(unset);
    const value = positive(text);
    return value instanceof type.errors ? err(invalid(name, `a number of ${unit} from 1 to 2147483647`)) : ok(value);
}

function retryDelaysMs(env: NodeJS.ProcessEnv): Result<number[], Error> {
    const name = "WEBHOOK_PROCESS_RETRY_DELAYS_MS";
    const text = env[name];
    if (!text) return ok([...config.webhook.defaultRetryDelaysMs]);
    const parts = text.split(",").map((part) => {
        const value = delay(part);
        return value instanceof type.errors
            ? err(invalid(name, "numbers of milliseconds with commas between them"))
            : ok(value);
    });
    return Result.combine(parts);
}

/** How long the periodic reconciliation waits after one run before the next. */
export function reconciliationIntervalMs(env: NodeJS.ProcessEnv): Result<number, Error> {
    const { defaultIntervalMs } = config.reconciliation;
    return positiveNumber(env, "RECONCILIATION_INTERVAL_MS", defaultIntervalMs, "milliseconds");
}

/** How the store checks the signature of a webhook, and processes the saved events. */
export function webhookSettings(env: NodeJS.ProcessEnv): Result<WebhookSettings, Error> {
    const { defaultToleranceSeconds, defaultMaxAttempts, defaultSweepIntervalMs } = config.webhook;
    return safeTry(function* () {
        return ok({
            secret: yield* requireVariable(env, "WEBHOOK_SECRET"),
            toleranceSeconds: yield* positiveNumber(
                env,
                "WEBHOOK_TOLERANCE_SECONDS",
                defaultToleranceSeconds,
                "seconds",
            ),
            maxAttempts: yield* positiveNumber(env, "WEBHOOK_PROCESS_MAX_ATTEMPTS", defaultMaxAttempts, "attempts"),
            retryDelaysMs: yield* retryDelaysMs(env),
            sweepIntervalMs: yield* positiveNumber(
                env,
                "WEBHOOK_SWEEP_INTERVAL_MS",
                defaultSweepIntervalMs,
                "milliseconds",
            ),
        });
    });
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface WebhookSettings {
    /** Shared with the operator, which signs its webhooks with it. */
    secret: string;
    /** How far from the clock of the store the signing time of a webhook may be. */
    toleranceSeconds: number;
    /** After this many failed attempts to process an event, it is stuck. */
    maxAttempts: number;
    /** The wait after each failed attempt. */
    retryDelaysMs: number[];
    /** The wait between the end of one sweep for due events and the start of the next. */
    sweepIntervalMs: number;
}
