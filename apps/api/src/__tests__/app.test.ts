import postgres from "postgres";
import { expect, test } from "vitest";
import { createApp } from "../app.js";

test("GET /health answers 200", async () => {
    // A pool connects with its first query, and the health check makes none.
    const database = postgres({ host: "127.0.0.1", port: 1 });
    const webhook = {
        secret: "test-only-webhook-secret",
        toleranceSeconds: 300,
        maxAttempts: 5,
        retryDelaysMs: [1_000],
        sweepIntervalMs: 1_000,
    };
    const app = createApp({ database, operatorUrl: "http://127.0.0.1:1", webhook });

    const response = await app.request("/health");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
    await database.end();
});
