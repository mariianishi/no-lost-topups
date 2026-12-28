import { afterEach, expect, test, vi } from "vitest";

vi.mock("@hono/node-server", () => ({ serve: vi.fn() }));

afterEach(() => {
    // The tests of the refusals must not fail the test run.
    process.exitCode = undefined;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

/** Runs index.ts, as Node does at the start of the service, with a server that only records. */
async function start(env: Record<string, string>) {
    vi.resetModules();
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    const { serve } = await import("@hono/node-server");
    const { logger } = await import("@no-lost-topups/shared/logger");
    const error = vi.spyOn(logger, "error").mockImplementation(() => logger);
    vi.mocked(serve).mockClear();
    await import("../index.js");
    return { serve: vi.mocked(serve), error };
}

// Every setting is stubbed, so none comes from the shell or from .env.
const WEBHOOK_ENV = {
    WEBHOOK_SECRET: "test-only-webhook-secret",
    WEBHOOK_TOLERANCE_SECONDS: "",
    WEBHOOK_PROCESS_MAX_ATTEMPTS: "",
    WEBHOOK_PROCESS_RETRY_DELAYS_MS: "",
    WEBHOOK_SWEEP_INTERVAL_MS: "",
    RECONCILIATION_INTERVAL_MS: "",
};

test.each<[string, Record<string, string>, string]>([
    ["without WEBHOOK_SECRET", { WEBHOOK_SECRET: "" }, "WEBHOOK_SECRET is not set, see .env.example"],
    [
        "with a bad webhook setting",
        { WEBHOOK_SWEEP_INTERVAL_MS: "soon" },
        "WEBHOOK_SWEEP_INTERVAL_MS must be a number of milliseconds from 1 to 2147483647",
    ],
    [
        "with a RECONCILIATION_INTERVAL_MS of 0",
        { RECONCILIATION_INTERVAL_MS: "0" },
        "RECONCILIATION_INTERVAL_MS must be a number of milliseconds from 1 to 2147483647",
    ],
    [
        "with a RECONCILIATION_INTERVAL_MS of soon",
        { RECONCILIATION_INTERVAL_MS: "soon" },
        "RECONCILIATION_INTERVAL_MS must be a number of milliseconds from 1 to 2147483647",
    ],
])("%s the api logs why, serves nothing and exits non-zero", async (_name, env, reason) => {
    const { serve, error } = await start({
        DATABASE_URL: "postgres://store_app:test-only-password@127.0.0.1:1/store_test",
        DATABASE_SERVER: "",
        ...WEBHOOK_ENV,
        ...env,
    });

    expect(serve).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledExactlyOnceWith("api not started", { reason });
    expect(process.exitCode).toBe(1);
});

test("without DATABASE_URL the api logs why, serves nothing and exits non-zero", async () => {
    const { serve, error } = await start({ DATABASE_URL: "", DATABASE_SERVER: "" });

    expect(serve).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledExactlyOnceWith("api not started", {
        reason: "DATABASE_URL is not set, see .env.example",
    });
    expect(process.exitCode).toBe(1);
});

test("with a database that cannot be reached the api serves nothing and exits non-zero", async () => {
    // Port 1 has no server. It is only in DATABASE_SERVER, so the failure shows that it was used.
    const { serve, error } = await start({
        DATABASE_URL: "postgres://store_app:test-only-password@127.0.0.1:5434/store_test",
        DATABASE_SERVER: "127.0.0.1:1",
        ...WEBHOOK_ENV,
    });

    expect(serve).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledExactlyOnceWith("api not started", {
        reason: expect.stringContaining("Cannot reach the database server at 127.0.0.1:1") as string,
    });
    expect(JSON.stringify(error.mock.calls)).not.toContain("test-only-password");
    expect(process.exitCode).toBe(1);
});
