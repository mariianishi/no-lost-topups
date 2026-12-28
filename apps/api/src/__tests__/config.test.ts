import { expect, test } from "vitest";
import { databaseUrl, operatorUrl, reconciliationIntervalMs, webhookSettings } from "../config.js";

const URL_ON_THE_HOST = "postgres://store_app:test-only%40pass@127.0.0.1:5434/store";

test("DATABASE_SERVER replaces the host and port, and keeps user, password and database", () => {
    const url = databaseUrl({ DATABASE_URL: URL_ON_THE_HOST, DATABASE_SERVER: "postgres:5432" });

    expect(url._unsafeUnwrap()).toBe("postgres://store_app:test-only%40pass@postgres:5432/store");
});

test.each<[string, NodeJS.ProcessEnv]>([
    ["without DATABASE_SERVER", {}],
    ["with an empty DATABASE_SERVER", { DATABASE_SERVER: "" }],
])("%s the database URL is DATABASE_URL as it is", (_name, env) => {
    const url = databaseUrl({ ...env, DATABASE_URL: URL_ON_THE_HOST });

    expect(url._unsafeUnwrap()).toBe(URL_ON_THE_HOST);
});

test.each<[string, NodeJS.ProcessEnv]>([
    ["a missing", {}],
    ["an empty", { DATABASE_URL: "" }],
])("%s DATABASE_URL is an error that names the variable", (_name, env) => {
    const url = databaseUrl({ ...env, DATABASE_SERVER: "postgres:5432" });

    expect(url._unsafeUnwrapErr().message).toBe("DATABASE_URL is not set, see .env.example");
});

test.each(["postgres", "postgres:5432/other", "user@postgres:5432", "a host:5432", "db:notaport"])(
    'a DATABASE_SERVER of "%s" is refused, and the error holds no password',
    (server) => {
        const url = databaseUrl({ DATABASE_URL: URL_ON_THE_HOST, DATABASE_SERVER: server });

        expect(url._unsafeUnwrapErr().message).toBe("DATABASE_SERVER must be a host and a port, such as postgres:5432");
    },
);

test("a DATABASE_URL that is not a Postgres URL is refused", () => {
    const url = databaseUrl({ DATABASE_URL: "store", DATABASE_SERVER: "postgres:5432" });

    expect(url._unsafeUnwrapErr().message).toBe("The database URL is not a postgres:// URL");
});

test.each<[string, NodeJS.ProcessEnv]>([
    ["without OPERATOR_URL", {}],
    ["with an empty OPERATOR_URL", { OPERATOR_URL: "" }],
])("%s the operator is at http://127.0.0.1:3001", (_name, env) => {
    expect(operatorUrl(env)).toBe("http://127.0.0.1:3001");
});

test("OPERATOR_URL is the address of the operator", () => {
    expect(operatorUrl({ OPERATOR_URL: "http://127.0.0.1:4001" })).toBe("http://127.0.0.1:4001");
});

const WEBHOOK_DEFAULTS = {
    secret: "test-only-webhook-secret",
    toleranceSeconds: 300,
    maxAttempts: 5,
    retryDelaysMs: [1_000, 5_000, 30_000, 120_000, 600_000],
    sweepIntervalMs: 1_000,
};

test.each<[string, NodeJS.ProcessEnv]>([
    ["unset", {}],
    [
        "empty",
        {
            WEBHOOK_TOLERANCE_SECONDS: "",
            WEBHOOK_PROCESS_MAX_ATTEMPTS: "",
            WEBHOOK_PROCESS_RETRY_DELAYS_MS: "",
            WEBHOOK_SWEEP_INTERVAL_MS: "",
        },
    ],
])("%s webhook settings mean the defaults", (_name, env) => {
    const settings = webhookSettings({ ...env, WEBHOOK_SECRET: "test-only-webhook-secret" });

    expect(settings._unsafeUnwrap()).toEqual(WEBHOOK_DEFAULTS);
});

test("the webhook settings are read from the environment", () => {
    const settings = webhookSettings({
        WEBHOOK_SECRET: "test-only-other-secret",
        WEBHOOK_TOLERANCE_SECONDS: "60",
        WEBHOOK_PROCESS_MAX_ATTEMPTS: "3",
        WEBHOOK_PROCESS_RETRY_DELAYS_MS: "0,250",
        WEBHOOK_SWEEP_INTERVAL_MS: "500",
    });

    expect(settings._unsafeUnwrap()).toEqual({
        secret: "test-only-other-secret",
        toleranceSeconds: 60,
        maxAttempts: 3,
        retryDelaysMs: [0, 250],
        sweepIntervalMs: 500,
    });
});

test.each<[string, NodeJS.ProcessEnv]>([
    ["a missing", {}],
    ["an empty", { WEBHOOK_SECRET: "" }],
])("%s WEBHOOK_SECRET is an error that names the variable", (_name, env) => {
    expect(webhookSettings(env)._unsafeUnwrapErr().message).toBe("WEBHOOK_SECRET is not set, see .env.example");
});

// The whole message is fixed, so it holds nothing of the value that was refused.
const EXPECTED: Record<string, string> = {
    WEBHOOK_TOLERANCE_SECONDS: "a number of seconds from 1 to 2147483647",
    WEBHOOK_PROCESS_MAX_ATTEMPTS: "a number of attempts from 1 to 2147483647",
    WEBHOOK_PROCESS_RETRY_DELAYS_MS: "numbers of milliseconds with commas between them",
    WEBHOOK_SWEEP_INTERVAL_MS: "a number of milliseconds from 1 to 2147483647",
};

test.each([
    ["WEBHOOK_TOLERANCE_SECONDS", "0"],
    ["WEBHOOK_TOLERANCE_SECONDS", "-300"],
    ["WEBHOOK_TOLERANCE_SECONDS", "5m"],
    ["WEBHOOK_PROCESS_MAX_ATTEMPTS", "0"],
    ["WEBHOOK_PROCESS_MAX_ATTEMPTS", "1.5"],
    ["WEBHOOK_PROCESS_MAX_ATTEMPTS", "2147483648"],
    ["WEBHOOK_PROCESS_RETRY_DELAYS_MS", "1000,,5000"],
    ["WEBHOOK_PROCESS_RETRY_DELAYS_MS", "1000;5000"],
    ["WEBHOOK_PROCESS_RETRY_DELAYS_MS", "-1"],
    ["WEBHOOK_SWEEP_INTERVAL_MS", "0"],
    ["WEBHOOK_SWEEP_INTERVAL_MS", "2147483648"],
    ["WEBHOOK_SWEEP_INTERVAL_MS", "1s"],
])("a %s of %s is an error that names the variable and not the value", (name, value) => {
    const settings = webhookSettings({ WEBHOOK_SECRET: "test-only-webhook-secret", [name]: value });

    expect(settings._unsafeUnwrapErr().message).toBe(`${name} must be ${EXPECTED[name]}`);
});

test.each<[string, NodeJS.ProcessEnv, number]>([
    ["an unset", {}, 30_000],
    ["an empty", { RECONCILIATION_INTERVAL_MS: "" }, 30_000],
    ["a set", { RECONCILIATION_INTERVAL_MS: "500" }, 500],
])("%s RECONCILIATION_INTERVAL_MS gives the interval", (_name, env, interval) => {
    expect(reconciliationIntervalMs(env)._unsafeUnwrap()).toBe(interval);
});

test.each(["0", "soon", "2147483648"])("a RECONCILIATION_INTERVAL_MS of %s is an error", (value) => {
    const interval = reconciliationIntervalMs({ RECONCILIATION_INTERVAL_MS: value });

    expect(interval._unsafeUnwrapErr().message).toBe(
        "RECONCILIATION_INTERVAL_MS must be a number of milliseconds from 1 to 2147483647",
    );
});
