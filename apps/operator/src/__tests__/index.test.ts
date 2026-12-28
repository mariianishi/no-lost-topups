import { afterEach, expect, test, vi } from "vitest";

vi.mock("@hono/node-server", () => ({ serve: vi.fn() }));

afterEach(() => {
    // The test of the refusal must not fail the test run.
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

test("the operator serves on port 3001 with good webhook settings", async () => {
    const { serve, error } = await start({
        WEBHOOK_URL: "http://127.0.0.1:1/webhooks",
        WEBHOOK_SECRET: "test-only-webhook-secret",
        WEBHOOK_TIMEOUT_MS: "",
        WEBHOOK_RETRY_DELAYS_MS: "",
    });

    expect(serve).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ port: 3001 }), expect.any(Function));
    expect(error).not.toHaveBeenCalled();
    expect(process.exitCode).toBeUndefined();
});

test("with a bad setting the operator logs why, serves nothing and exits non-zero", async () => {
    const { serve, error } = await start({
        WEBHOOK_URL: "http://127.0.0.1:1/webhooks",
        WEBHOOK_SECRET: "",
    });

    expect(serve).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledExactlyOnceWith("operator not started", {
        reason: "WEBHOOK_SECRET is not set, see .env.example",
    });
    expect(process.exitCode).toBe(1);
});

test("with a bad value of the test controls the operator does not start", async () => {
    const { serve, error } = await start({
        WEBHOOK_URL: "http://127.0.0.1:1/webhooks",
        WEBHOOK_SECRET: "test-only-webhook-secret",
        WEBHOOK_TIMEOUT_MS: "",
        WEBHOOK_RETRY_DELAYS_MS: "",
        OPERATOR_TEST_CONTROLS: "yes",
    });

    expect(serve).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledExactlyOnceWith("operator not started", {
        reason: "OPERATOR_TEST_CONTROLS must be true or false",
    });
    expect(process.exitCode).toBe(1);
});
