// The scenarios of the operator and its test-only controls, sent to receivers of the tests' own.
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { logger } from "@no-lost-topups/shared/logger";
import type { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { createApp, createOperator, type AppOptions } from "../../app.js";
import type { Payment, PaymentPage } from "../../payments/store.js";

const SECRET = "test-only-webhook-secret";
const PATIENCE = { timeout: 5_000, interval: 5 };
/** Less than the default delay of 5 s, and than a delay of 1 s. */
const AT_ONCE = { timeout: 900, interval: 5 };
const DEFAULT_SETTING = { scenario: "deliver", delay_seconds: 5 };
const CONTROLS_ON = { OPERATOR_TEST_CONTROLS: "true" };

/** Every line that the operator logs. */
let lines: [string, Record<string, unknown>][] = [];

beforeEach(() => {
    lines = [];
    for (const level of ["info", "warn", "error"] as const) {
        vi.spyOn(logger, level).mockImplementation((...call: unknown[]) => {
            lines.push(call as [string, Record<string, unknown>]);
            return logger;
        });
    }
});

afterEach(() => {
    vi.restoreAllMocks();
});

const logged = (message: string) => lines.filter(([line]) => line === message).map(([, fields]) => fields);

/** A receiver of the test's own on a free port. It closes when the test ends. */
async function receiver(
    status: (body: string, earlier: Arrival[]) => number = () => 200,
): Promise<{ url: string; arrivals: Arrival[] }> {
    const arrivals: Arrival[] = [];
    const server = createServer((request, response) => {
        const chunks: Buffer[] = [];
        request.on("data", (chunk: Buffer) => chunks.push(chunk));
        request.on("end", () => {
            const body = Buffer.concat(chunks).toString("utf8");
            const chosen = status(body, arrivals);
            arrivals.push({ headers: request.headers, body, arrivedAt: performance.now() });
            response.writeHead(chosen).end();
        });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    onTestFinished(() => {
        server.closeAllConnections();
        server.close();
    });
    const { port } = server.address() as AddressInfo;
    return { url: `http://127.0.0.1:${port}/webhooks`, arrivals };
}

const eventOf = ({ body }: Arrival) => JSON.parse(body) as Event;

/** The timestamp of the signature header, after checking the signature against the body. */
function signedAt({ headers, body }: Arrival): number {
    const header = String(headers["operator-signature"]);
    const [, timestamp, signature] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header) ?? [];
    expect(signature).toBe(createHmac("sha256", SECRET).update(`${timestamp}.${body}`).digest("hex"));
    return Number(timestamp);
}

/** An operator that sends to the URL. What it still has to send is cancelled when the test ends. */
function operator(url: string, env: NodeJS.ProcessEnv = {}, options: Pick<AppOptions, "now"> = {}): Hono {
    const app = createOperator(
        {
            WEBHOOK_URL: url,
            WEBHOOK_SECRET: SECRET,
            WEBHOOK_TIMEOUT_MS: "2000",
            WEBHOOK_RETRY_DELAYS_MS: "20,40,80",
            ...env,
        },
        options,
    )._unsafeUnwrap();
    onTestFinished(async () => {
        await reset(app);
    });
    return app;
}

async function send(app: Hono, method: string, path: string, body?: unknown): Promise<Response> {
    return app.request(path, {
        method,
        ...(body !== undefined && {
            headers: { "content-type": "application/json" },
            body: typeof body === "string" ? body : JSON.stringify(body),
        }),
    });
}

const reset = (app: Hono) => send(app, "POST", "/reset");
const change = (app: Hono, id: string, body: unknown) => send(app, "PATCH", `/test/payments/${id}`, body);
const resend = (app: Hono, id: string) => send(app, "POST", `/test/payments/${id}/webhook`);

async function setScenario(app: Hono, body: Record<string, unknown>): Promise<unknown> {
    const response = await send(app, "PUT", "/scenario", body);
    expect(response.status).toBe(200);
    return response.json();
}

async function scenario(app: Hono): Promise<unknown> {
    const response = await send(app, "GET", "/scenario");
    expect(response.status).toBe(200);
    return response.json();
}

async function create(app: Hono, reference: string): Promise<Payment> {
    const response = await send(app, "POST", "/payments", { reference, amount_cents: 5000 });
    expect(response.status).toBe(201);
    return (await response.json()) as Payment;
}

/** The payment as the get endpoint shows it, after checking that the list shows the same. */
async function shown(app: Hono, id: string): Promise<Payment> {
    const got = (await (await send(app, "GET", `/payments/${id}`)).json()) as Payment;
    const page = (await (await send(app, "GET", "/payments")).json()) as PaymentPage;
    expect(page.payments.find((payment) => payment.id === id)).toEqual(got);
    return got;
}

describe("the scenario", () => {
    /** An operator for tests that make no payment, so it sends nothing. */
    const idle = () => operator("http://127.0.0.1:1/webhooks");

    test("is deliver with a delay of 5 s at first", async () => {
        expect(await scenario(idle())).toEqual(DEFAULT_SETTING);
    });

    test.each(["deliver", "delay", "drop", "fail"])(
        "is set to %s by a PUT, which answers with the setting",
        async (name) => {
            const app = idle();
            const setting = { scenario: name, delay_seconds: 30 };

            expect(await setScenario(app, setting)).toEqual(setting);
            expect(await scenario(app)).toEqual(setting);
        },
    );

    test.each([0, 3600])("takes a delay of %i s", async (seconds) => {
        const setting = { scenario: "delay", delay_seconds: seconds };

        expect(await setScenario(idle(), setting)).toEqual(setting);
    });

    test("has a delay of 5 s after a PUT without one", async () => {
        const app = idle();
        await setScenario(app, { scenario: "delay", delay_seconds: 30 });

        expect(await setScenario(app, { scenario: "delay" })).toEqual({
            scenario: "delay",
            delay_seconds: 5,
        });
    });

    test.each<[string, unknown]>([
        ["the scenario later", { scenario: "later" }],
        ["no scenario", { delay_seconds: 1 }],
        ["delay_seconds -1", { scenario: "delay", delay_seconds: -1 }],
        ["delay_seconds 1.5", { scenario: "delay", delay_seconds: 1.5 }],
        ['delay_seconds "5"', { scenario: "delay", delay_seconds: "5" }],
        ["delay_seconds 3601", { scenario: "delay", delay_seconds: 3601 }],
        ["delay_seconds null", { scenario: "delay", delay_seconds: null }],
        ["a field it does not have", { scenario: "delay", delay: 1 }],
        ["nothing", {}],
        ["a body that is not JSON", "scenario=drop"],
    ])("refuses %s, and keeps the setting", async (_name, body) => {
        const app = idle();
        const setting = await setScenario(app, { scenario: "fail", delay_seconds: 7 });

        const response = await send(app, "PUT", "/scenario", body);

        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: "invalid_request" });
        expect(await scenario(app)).toEqual(setting);
    });

    test("is logged when it is set", async () => {
        await setScenario(idle(), { scenario: "drop" });

        expect(logged("scenario set")).toEqual([{ scenario: "drop", delay_seconds: 5 }]);
    });
});

describe("a new payment under the scenario", () => {
    test("deliver: has its webhook sent at once", async () => {
        const { url, arrivals } = await receiver();
        const app = operator(url);
        await setScenario(app, { scenario: "deliver", delay_seconds: 3600 });

        const payments = [await create(app, "topup-1"), await create(app, "topup-2")];
        await expect.poll(() => arrivals.length, AT_ONCE).toBe(2);

        expect(payments.map((payment) => payment.status)).toEqual(["succeeded", "succeeded"]);
        expect(arrivals.map((arrival) => eventOf(arrival).payment.id).sort()).toEqual(
            payments.map((payment) => payment.id).sort(),
        );
    });

    test("delay: has its webhook sent after the delay, retried and signed as it is sent", async () => {
        let time = Date.parse("2026-12-28T10:00:00.000Z");
        // Refuses the first attempt of each event.
        const { url, arrivals } = await receiver((body, earlier) =>
            earlier.some((arrival) => arrival.body === body) ? 200 : 500,
        );
        const app = operator(url, {}, { now: () => new Date(time) });
        await setScenario(app, { scenario: "delay", delay_seconds: 1 });

        const started = performance.now();
        const first = await create(app, "topup-1");
        const second = await create(app, "topup-2");
        const created = performance.now();
        time += 600_000;

        expect([first.status, second.status]).toEqual(["succeeded", "succeeded"]);
        // Neither create waited for the delay.
        expect(created - started).toBeLessThan(AT_ONCE.timeout);
        await expect.poll(() => logged("webhook delivered").length, PATIENCE).toBe(2);
        expect(arrivals).toHaveLength(4);
        for (const payment of [first, second]) {
            const attempts = arrivals.filter((arrival) => eventOf(arrival).payment.id === payment.id);
            expect(attempts).toHaveLength(2);
            expect(attempts[1]!.body).toBe(attempts[0]!.body);
            expect(eventOf(attempts[0]!).payment).toEqual(payment);
            expect(attempts[0]!.arrivedAt - started).toBeGreaterThanOrEqual(990);
            expect(attempts[0]!.arrivedAt - created).toBeLessThanOrEqual(3_000);
            expect(attempts.map(signedAt)).toEqual([time / 1000, time / 1000]);
        }
    });

    test("delay: with 0 seconds has its webhook sent at once", async () => {
        const { url, arrivals } = await receiver();
        const app = operator(url);
        await setScenario(app, { scenario: "delay", delay_seconds: 0 });

        await create(app, "topup-1");

        await expect.poll(() => arrivals.length, AT_ONCE).toBe(1);
    });

    test("drop: succeeds, and no webhook is ever sent", async () => {
        const { url, arrivals } = await receiver();
        const app = operator(url);
        await setScenario(app, { scenario: "drop" });

        const first = await create(app, "topup-1");
        const second = await create(app, "topup-2");
        await sleep(2_000);

        expect((await shown(app, first.id)).status).toBe("succeeded");
        expect((await shown(app, second.id)).status).toBe("succeeded");
        expect(logged("webhook dropped")).toEqual([
            { scenario: "drop", payment_id: first.id },
            { scenario: "drop", payment_id: second.id },
        ]);
        expect(arrivals).toEqual([]);
    });

    test("fail: is failed, in its webhook too, which is sent at once", async () => {
        const { url, arrivals } = await receiver();
        const app = operator(url);
        await setScenario(app, { scenario: "fail" });

        const payments = [await create(app, "topup-1"), await create(app, "topup-2")];
        await expect.poll(() => arrivals.length, AT_ONCE).toBe(2);

        expect(payments.map((payment) => payment.status)).toEqual(["failed", "failed"]);
        expect((await shown(app, payments[0]!.id)).status).toBe("failed");
        expect(arrivals.map((arrival) => eventOf(arrival).payment.status)).toEqual(["failed", "failed"]);
    });

    test("fail: has its webhook retried as usual", async () => {
        const { url, arrivals } = await receiver(() => 500);
        const app = operator(url);
        await setScenario(app, { scenario: "fail" });

        await create(app, "topup-1");

        await expect.poll(() => logged("webhook gave up").length, PATIENCE).toBe(1);
        expect(arrivals).toHaveLength(4);
    });
});

describe("a change of the scenario", () => {
    test("does not reach a webhook that is waiting", async () => {
        const { url, arrivals } = await receiver();
        const app = operator(url);
        await setScenario(app, { scenario: "delay", delay_seconds: 1 });
        const payment = await create(app, "topup-1");

        await setScenario(app, { scenario: "drop" });

        await expect.poll(() => arrivals.length, PATIENCE).toBe(1);
        expect(eventOf(arrivals[0]!).payment).toEqual(payment);
    });

    test("is not applied by a repeated create, which sends nothing", async () => {
        const { url, arrivals } = await receiver();
        const app = operator(url);
        await setScenario(app, { scenario: "drop" });
        const payment = await create(app, "topup-1");
        await setScenario(app, { scenario: "fail" });

        const repeated = await send(app, "POST", "/payments", {
            reference: "topup-1",
            amount_cents: 5000,
        });
        await sleep(200);

        expect(repeated.status).toBe(200);
        expect(await repeated.json()).toEqual(payment);
        expect(arrivals).toEqual([]);
    });
});

describe("POST /reset", () => {
    test("cancels a delayed webhook, and restores deliver with a delay of 5 s", async () => {
        const { url, arrivals } = await receiver();
        const app = operator(url);
        await setScenario(app, { scenario: "delay", delay_seconds: 1 });
        await create(app, "topup-1");

        expect((await reset(app)).status).toBe(204);
        await sleep(1_500);

        expect(arrivals).toEqual([]);
        expect(await scenario(app)).toEqual(DEFAULT_SETTING);
    });
});

describe("the test controls, switched on", () => {
    /** A 5000 payment whose webhook was dropped, so only a test control can send one. */
    async function dropped() {
        const { url, arrivals } = await receiver();
        const app = operator(url, CONTROLS_ON);
        await setScenario(app, { scenario: "drop" });
        return { app, arrivals, payment: await create(app, "topup-1") };
    }

    test.each<Partial<Payment>>([
        { status: "processing" },
        { status: "failed" },
        { amount_cents: 6000 },
        { currency: "EUR" },
        { status: "processing", amount_cents: 6000, currency: "EUR" },
    ])("change a payment to %j, and send no webhook", async (changes) => {
        const { app, arrivals, payment } = await dropped();

        const response = await change(app, payment.id, changes);

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ ...payment, ...changes });
        expect(await shown(app, payment.id)).toEqual({ ...payment, ...changes });
        await sleep(100);
        expect(arrivals).toEqual([]);
        expect(logged("payment changed")).toEqual([{ payment_id: payment.id }]);
    });

    test("can change a payment back", async () => {
        const { app, payment } = await dropped();
        await change(app, payment.id, { status: "processing", amount_cents: 6000, currency: "EUR" });

        await change(app, payment.id, { status: "succeeded", amount_cents: 5000, currency: "USD" });

        expect(await shown(app, payment.id)).toEqual(payment);
    });

    test("leave a repeated create comparing the amount it asked for", async () => {
        const { app, payment } = await dropped();
        await change(app, payment.id, { amount_cents: 6000 });
        const repeat = (amount: number) =>
            send(app, "POST", "/payments", { reference: "topup-1", amount_cents: amount });

        const same = await repeat(5000);
        expect(same.status).toBe(200);
        expect(await same.json()).toEqual({ ...payment, amount_cents: 6000 });
        expect((await repeat(6000)).status).toBe(409);
    });

    test("send the current payment at once, with a new event id each time", async () => {
        const { app, arrivals, payment } = await dropped();
        await setScenario(app, { scenario: "delay", delay_seconds: 3600 });
        await change(app, payment.id, { status: "processing" });

        const first = await resend(app, payment.id);
        await expect.poll(() => arrivals.length, AT_ONCE).toBe(1);
        await change(app, payment.id, { currency: "EUR" });
        await setScenario(app, { scenario: "drop" });
        const second = await resend(app, payment.id);
        await expect.poll(() => arrivals.length, AT_ONCE).toBe(2);

        expect([first.status, second.status]).toEqual([202, 202]);
        const events = arrivals.map(eventOf);
        expect(await first.json()).toEqual({ event_id: events[0]!.event_id });
        expect(await second.json()).toEqual({ event_id: events[1]!.event_id });
        expect(events[0]!.event_id).not.toBe(events[1]!.event_id);
        expect(events[0]!.payment).toEqual({ ...payment, status: "processing" });
        expect(events[1]!.payment).toEqual({ ...payment, status: "processing", currency: "EUR" });
        arrivals.forEach(signedAt);
    });

    test("do not alter an event that is waiting or being retried", async () => {
        const { url, arrivals } = await receiver((_body, earlier) => (earlier.length === 0 ? 500 : 200));
        const app = operator(url, CONTROLS_ON);
        await setScenario(app, { scenario: "delay", delay_seconds: 1 });
        const payment = await create(app, "topup-1");

        await change(app, payment.id, { status: "failed", amount_cents: 6000 });
        await expect.poll(() => logged("webhook delivered").length, PATIENCE).toBe(1);

        expect(arrivals).toHaveLength(2);
        expect(arrivals[1]!.body).toBe(arrivals[0]!.body);
        expect(eventOf(arrivals[0]!).payment).toEqual(payment);
    });

    test.each<[string, unknown]>([
        ["nothing", {}],
        ["the status paid", { status: "paid" }],
        ["amount_cents 0", { amount_cents: 0 }],
        ["amount_cents 1.5", { amount_cents: 1.5 }],
        ['amount_cents "6000"', { amount_cents: "6000" }],
        ["amount_cents 2147483648", { amount_cents: 2147483648 }],
        ["the currency eur", { currency: "eur" }],
        ["the currency EURO", { currency: "EURO" }],
        ["one bad value among good ones", { status: "processing", currency: "eur" }],
        ["the id of the payment", { id: "another", status: "processing" }],
        ["a body that is not JSON", "status=processing"],
    ])("refuse %s, and change nothing", async (_name, body) => {
        const { app, payment } = await dropped();

        const response = await change(app, payment.id, body);

        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: "invalid_request" });
        expect(await shown(app, payment.id)).toEqual(payment);
    });

    test("answer 404 for an unknown id", async () => {
        const { app, arrivals } = await dropped();

        for (const response of [await change(app, "unknown", { status: "processing" }), await resend(app, "unknown")]) {
            expect(response.status).toBe(404);
            expect(await response.json()).toEqual({ error: "not_found" });
        }
        await sleep(100);
        expect(arrivals).toEqual([]);
    });

    test("log no secret, signature, header or URL", async () => {
        const { app, arrivals, payment } = await dropped();
        await change(app, payment.id, { status: "processing" });
        await resend(app, payment.id);
        await expect.poll(() => logged("webhook delivered").length, PATIENCE).toBe(1);

        const text = JSON.stringify(lines);
        expect(arrivals).toHaveLength(1);
        expect(text).not.toContain(SECRET);
        expect(text).not.toContain("127.0.0.1");
        expect(text).not.toMatch(/v1=|[0-9a-f]{64}|signature|headers/i);
    });
});

describe("the test controls, switched off", () => {
    test.each<[string, NodeJS.ProcessEnv]>([
        ["unset", {}],
        ["empty", { OPERATOR_TEST_CONTROLS: "" }],
        ["false", { OPERATOR_TEST_CONTROLS: "false" }],
    ])(
        "answer 404 when OPERATOR_TEST_CONTROLS is %s, and do nothing, while the scenario and the reset work",
        async (_name, env) => {
            const { url, arrivals } = await receiver();
            const app = operator(url, env);
            await setScenario(app, { scenario: "drop" });
            const payment = await create(app, "topup-1");

            for (const response of [
                await change(app, payment.id, { status: "processing" }),
                await resend(app, payment.id),
            ]) {
                expect(response.status).toBe(404);
                expect(await response.json()).toEqual({ error: "not_found" });
            }
            await sleep(100);

            expect(await shown(app, payment.id)).toEqual(payment);
            expect(arrivals).toEqual([]);
            expect((await reset(app)).status).toBe(204);
            expect(await scenario(app)).toEqual(DEFAULT_SETTING);
        },
    );

    test("answer 404 in an app made without settings", async () => {
        const app = createApp();
        const payment = await create(app, "topup-1");

        const response = await change(app, payment.id, { status: "processing" });

        expect(response.status).toBe(404);
        expect(await response.json()).toEqual({ error: "not_found" });
        expect(await shown(app, payment.id)).toEqual(payment);
    });

    test("stop the start of the operator with another value, in an error that names it", () => {
        const result = createOperator({
            WEBHOOK_URL: "http://127.0.0.1:1/webhooks",
            WEBHOOK_SECRET: SECRET,
            OPERATOR_TEST_CONTROLS: "yes",
        });

        expect(result._unsafeUnwrapErr().message).toContain("OPERATOR_TEST_CONTROLS");
    });
});

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

interface Arrival {
    headers: IncomingHttpHeaders;
    body: string;
    arrivedAt: number;
}

interface Event {
    event_id: string;
    payment: Payment;
}
