import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { API, OPERATOR, resetOperator, setScenario, setSchedule } from "./support.js";

// The store answers a signed webhook with 2xx, so an attempt fails here because the api service is
// stopped.

test.use({ baseURL: OPERATOR });

const compose = (...args: string[]) =>
    promisify(execFile)("docker", ["compose", ...args], { maxBuffer: 64 * 1024 * 1024 });

test.beforeAll(async () => {
    await compose("stop", "api");
});

// Runs after a failed test too, so the stack is left with its api service.
test.afterAll(async ({ request }) => {
    test.setTimeout(60_000);
    await compose("start", "api");
    const health = () =>
        fetch(`${API}/health`).then(
            (response) => response.status,
            () => undefined,
        );
    await expect.poll(health, { timeout: 45_000 }).toBe(200);
    // The api service starts with the periodic reconciliation on.
    await setSchedule(request, false);
});

// Another scenario, set by hand or by an earlier test, would delay or drop the webhook.
test.beforeEach(async ({ request }) => {
    await setScenario(request, "deliver");
});

// Cancels the retries that are still waiting, and removes the payments made here.
test.afterEach(async ({ request }) => {
    await resetOperator(request);
});

/** The lines that the operator has logged about the webhook of one payment, oldest first. */
async function webhookLines(paymentId: string): Promise<WebhookLine[]> {
    // Only the last minutes, which cover a whole test, because the log grows as long as the stack
    // runs.
    const { stdout } = await compose("logs", "--no-log-prefix", "--since", "5m", "operator");
    return stdout
        .split("\n")
        .filter((line) => line.startsWith("{"))
        .map((line) => JSON.parse(line) as WebhookLine)
        .filter((line) => line.payment_id === paymentId);
}

async function createPayment(request: APIRequestContext): Promise<string> {
    const response = await request.post("/payments", {
        data: { reference: randomUUID(), amount_cents: 5000 },
    });
    expect(response.status()).toBe(201);
    return ((await response.json()) as { id: string }).id;
}

const summary = ({ message, attempt, status, reason }: WebhookLine) => ({ message, attempt, status, reason });
// With no status and with a reason: the attempt got no answer.
const failed = (attempt: number) => ({
    message: "webhook attempt failed",
    attempt,
    reason: expect.any(String),
});

test("a webhook that the store does not answer is sent 4 times and then given up", async ({ request }) => {
    // The three retry delays of the stack add up to 42 seconds.
    test.setTimeout(90_000);
    const paymentId = await createPayment(request);

    await expect
        .poll(async () => (await webhookLines(paymentId)).at(-1)?.message, {
            timeout: 60_000,
            intervals: [1000],
        })
        .toBe("webhook gave up");

    const lines = await webhookLines(paymentId);
    expect(lines.map(summary)).toEqual([
        failed(1),
        failed(2),
        failed(3),
        failed(4),
        { message: "webhook gave up", attempt: 4 },
    ]);
    expect(lines[0]!.event_id).toEqual(expect.any(String));
    expect(new Set(lines.map((line) => line.event_id)).size).toBe(1);

    const times = lines.slice(0, 4).map((line) => Date.parse(line.timestamp));
    const bounds = [
        [1_900, 5_000],
        [9_900, 15_000],
        [29_900, 40_000],
    ] as const;
    for (const [index, [atLeast, atMost]] of bounds.entries()) {
        const gap = times[index + 1]! - times[index]!;
        expect(gap).toBeGreaterThanOrEqual(atLeast);
        expect(gap).toBeLessThanOrEqual(atMost);
    }
});

test("the reset cancels the retry that a webhook is waiting for", async ({ request }) => {
    const paymentId = await createPayment(request);
    await expect
        .poll(async () => (await webhookLines(paymentId)).length, {
            timeout: 10_000,
            intervals: [100],
        })
        .toBeGreaterThan(0);

    expect((await request.post("/reset")).status()).toBe(204);
    // The second attempt was due 2 seconds after the first.
    await sleep(5_000);

    expect((await webhookLines(paymentId)).map(summary)).toEqual([failed(1)]);
});

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

interface WebhookLine {
    timestamp: string;
    message: string;
    event_id: string;
    payment_id: string;
    attempt: number;
    status?: number;
    reason?: string;
}
