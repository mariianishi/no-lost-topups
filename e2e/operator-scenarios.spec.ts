import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { expect, test, type APIRequestContext } from "@playwright/test";

// Each test reads what the operator sent from its log, so it does not matter how the store answers.

test.use({ baseURL: "http://127.0.0.1:3001" });

// Cancels what is still waiting to be sent, removes the payments made here, and restores deliver.
test.afterEach(async ({ request }) => {
    expect((await request.post("/reset")).status()).toBe(204);
});

/** The lines that the operator has logged about one payment, oldest first. */
async function linesOf(paymentId: string): Promise<OperatorLine[]> {
    // Only the last minutes, which cover a whole test, because the log grows as long as the stack
    // runs.
    const { stdout } = await promisify(execFile)(
        "docker",
        ["compose", "logs", "--no-log-prefix", "--since", "5m", "operator"],
        { maxBuffer: 64 * 1024 * 1024 },
    );
    return stdout
        .split("\n")
        .filter((line) => line.startsWith("{"))
        .map((line) => JSON.parse(line) as OperatorLine)
        .filter((line) => line.payment_id === paymentId);
}

/** The lines of the attempts to send a webhook of the payment. */
const attemptsOf = async (paymentId: string) =>
    (await linesOf(paymentId)).filter(
        (line) => line.message === "webhook delivered" || line.message === "webhook attempt failed",
    );

/** Waits for the first attempt to send a webhook of the payment, and returns its line. */
async function firstAttempt(paymentId: string, timeout: number): Promise<OperatorLine> {
    await expect
        .poll(async () => (await attemptsOf(paymentId)).length, { timeout, intervals: [250] })
        .toBeGreaterThan(0);
    return (await attemptsOf(paymentId))[0]!;
}

/** How long after the payment was made the operator wrote the line, both by its own clock. */
const after = (payment: Payment, line: OperatorLine) => Date.parse(line.timestamp) - Date.parse(payment.created_at);

async function setScenario(
    request: APIRequestContext,
    setting: { scenario: string; delay_seconds?: number },
): Promise<void> {
    const response = await request.put("/scenario", { data: setting });
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ delay_seconds: 5, ...setting });
}

async function createPayment(request: APIRequestContext): Promise<Payment> {
    const response = await request.post("/payments", {
        data: { reference: randomUUID(), amount_cents: 5000 },
    });
    expect(response.status()).toBe(201);
    return (await response.json()) as Payment;
}

test("delay: the payment succeeds at once, and its webhook is sent 5 s later", async ({ request }) => {
    await setScenario(request, { scenario: "delay", delay_seconds: 5 });

    const payment = await createPayment(request);

    expect(payment.status).toBe("succeeded");
    const attempt = await firstAttempt(payment.id, 15_000);
    expect(attempt.attempt).toBe(1);
    expect(after(payment, attempt)).toBeGreaterThanOrEqual(4_900);
    expect(after(payment, attempt)).toBeLessThanOrEqual(10_000);
});

test("drop: no webhook is sent, until the test control sends one", async ({ request }) => {
    await setScenario(request, { scenario: "drop" });

    const payment = await createPayment(request);

    expect(payment.status).toBe("succeeded");
    await expect
        .poll(async () => (await linesOf(payment.id)).map((line) => line.message), { timeout: 5_000 })
        .toContain("webhook dropped");
    await sleep(5_000);
    expect(await attemptsOf(payment.id)).toEqual([]);

    const resent = await request.post(`/test/payments/${payment.id}/webhook`);
    expect(resent.status()).toBe(202);
    const { event_id } = (await resent.json()) as { event_id: string };
    expect((await firstAttempt(payment.id, 5_000)).event_id).toBe(event_id);
});

test("the test control makes a payment still processing and mismatched", async ({ request }) => {
    await setScenario(request, { scenario: "drop" });
    const payment = await createPayment(request);
    const changes = { status: "processing", amount_cents: 6000, currency: "EUR" };

    const changed = await request.patch(`/test/payments/${payment.id}`, { data: changes });

    expect(changed.status()).toBe(200);
    const fetched = await request.get(`/payments/${payment.id}`);
    expect(await fetched.json()).toEqual({ ...payment, ...changes });
});

test("fail: the payment is failed, and its webhook is sent at once", async ({ request }) => {
    await setScenario(request, { scenario: "fail" });

    const payment = await createPayment(request);

    expect(payment.status).toBe("failed");
    const fetched = await request.get(`/payments/${payment.id}`);
    expect(((await fetched.json()) as Payment).status).toBe("failed");
    await firstAttempt(payment.id, 5_000);
});

test("deliver again: after another scenario the webhook is sent at once", async ({ request }) => {
    await setScenario(request, { scenario: "drop" });
    await setScenario(request, { scenario: "deliver" });

    const payment = await createPayment(request);

    expect(payment.status).toBe("succeeded");
    expect(after(payment, await firstAttempt(payment.id, 5_000))).toBeLessThanOrEqual(5_000);
});

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

interface Payment {
    id: string;
    reference: string;
    amount_cents: number;
    currency: string;
    status: string;
    created_at: string;
}

interface OperatorLine {
    timestamp: string;
    message: string;
    event_id?: string;
    payment_id?: string;
    attempt?: number;
}
