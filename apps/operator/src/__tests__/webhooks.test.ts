import { createHmac } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { logger } from "@no-lost-topups/shared/logger";
import type { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { createApp, createOperator, type AppOptions } from "../app.js";
import type { Payment } from "../payments/store.js";

const SECRET = "test-only-webhook-secret";
/** Short timeout and delays, so that a test sees every attempt of a webhook. */
const FAST = { WEBHOOK_TIMEOUT_MS: "100", WEBHOOK_RETRY_DELAYS_MS: "20,40,80" };
const PATIENCE = { timeout: 5_000, interval: 5 };

/** Every line that the operator logs about a webhook. */
let lines: [string, Record<string, unknown>][] = [];

beforeEach(() => {
    lines = [];
    for (const level of ["info", "warn", "error"] as const) {
        vi.spyOn(logger, level).mockImplementation((...call: unknown[]) => {
            const [message, fields] = call as [string, Record<string, unknown>];
            if (message.startsWith("webhook")) lines.push([message, fields]);
            return logger;
        });
    }
});

afterEach(() => {
    vi.restoreAllMocks();
});

const messages = () => lines.map(([message]) => message);

async function listen(server: Server): Promise<string> {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/webhooks`;
}

/** A receiver of the test's own on a free port. It closes when the test ends. */
async function receiver(
    answer: (body: string, earlier: number) => Answer,
): Promise<{ url: string; arrivals: Arrival[] }> {
    const arrivals: Arrival[] = [];
    const server = createServer((request, response) => {
        const chunks: Buffer[] = [];
        request.on("data", (chunk: Buffer) => chunks.push(chunk));
        request.on("end", () => {
            const arrival: Arrival = {
                method: request.method!,
                url: request.url!,
                headers: request.headers,
                body: Buffer.concat(chunks).toString("utf8"),
                arrivedAt: performance.now(),
                dropped: false,
            };
            const chosen = answer(arrival.body, arrivals.length);
            arrivals.push(arrival);
            response.on("close", () => {
                arrival.dropped = !response.writableFinished;
            });
            if (chosen === "never") return;
            const { status, afterMs } = typeof chosen === "number" ? { status: chosen, afterMs: 0 } : chosen;
            setTimeout(() => {
                arrival.answeredAt = performance.now();
                // A redirect that was followed would show up as a request to another path.
                response.writeHead(status, { location: "/elsewhere" }).end();
            }, afterMs);
        });
    });
    const url = await listen(server);
    onTestFinished(() => {
        server.closeAllConnections();
        server.close();
    });
    return { url, arrivals };
}

/** An operator that sends to the URL. Its retries are cancelled when the test ends. */
function operator(url: string, env: NodeJS.ProcessEnv = {}, options: Pick<AppOptions, "now"> = {}): Hono {
    const app = createOperator({ WEBHOOK_URL: url, WEBHOOK_SECRET: SECRET, ...env }, options)._unsafeUnwrap();
    onTestFinished(async () => {
        await reset(app);
    });
    return app;
}

async function post(app: Hono, body: unknown): Promise<Response> {
    return app.request("/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
    });
}

async function create(app: Hono, reference: string): Promise<Payment> {
    const response = await post(app, { reference, amount_cents: 5000 });
    expect(response.status).toBe(201);
    return (await response.json()) as Payment;
}

async function reset(app: Hono): Promise<Response> {
    return app.request("/reset", { method: "POST" });
}

/** A clock that is one second later each time it is read. */
function tickingClock(): () => Date {
    let seconds = Date.parse("2026-12-28T10:00:00.000Z") / 1000;
    return () => new Date(seconds++ * 1000);
}

/** The timestamp of the signature header, after checking the signature against the body. */
function signedAt({ headers, body }: Arrival): number {
    const header = String(headers["operator-signature"]);
    const [, timestamp, signature] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header) ?? [];
    expect(signature).toBe(createHmac("sha256", SECRET).update(`${timestamp}.${body}`).digest("hex"));
    return Number(timestamp);
}

const eventOf = ({ body }: Arrival) => JSON.parse(body) as { event_id: string; payment: Payment };

describe("the webhook of a new payment", () => {
    test("is one signed JSON POST with the event and the payment, and a 200 ends it", async () => {
        const { url, arrivals } = await receiver(() => 200);
        const app = operator(url);
        const before = Math.floor(Date.now() / 1000);

        // Not ASCII, so signing other bytes than the ones sent would show.
        const payment = await create(app, "top-up é€ 1");
        await expect.poll(messages, PATIENCE).toEqual(["webhook delivered"]);

        const after = Math.floor(Date.now() / 1000);
        expect(arrivals).toHaveLength(1);
        const [arrival] = arrivals as [Arrival];
        expect(arrival.method).toBe("POST");
        expect(arrival.url).toBe("/webhooks");
        expect(arrival.headers["content-type"]).toBe("application/json");
        const event = eventOf(arrival);
        expect(event).toEqual({ event_id: expect.any(String) as string, payment });
        expect(event.event_id).not.toBe(payment.id);
        expect(signedAt(arrival)).toBeGreaterThanOrEqual(before);
        expect(signedAt(arrival)).toBeLessThanOrEqual(after);
        expect(lines).toEqual([
            [
                "webhook delivered",
                {
                    event_id: event.event_id,
                    payment_id: payment.id,
                    attempt: 1,
                    duration_ms: expect.any(Number) as number,
                    status: 200,
                },
            ],
        ]);
    });

    test("has an event id of its own for each payment", async () => {
        const { url, arrivals } = await receiver(() => 200);
        const app = operator(url);

        await create(app, "topup-1");
        await create(app, "topup-2");
        await expect.poll(() => arrivals.length, PATIENCE).toBe(2);

        expect(new Set(arrivals.map((arrival) => eventOf(arrival).event_id)).size).toBe(2);
    });

    test("is not sent for a repeated, conflicting or refused create", async () => {
        const { url, arrivals } = await receiver(() => 200);
        const app = operator(url);
        const first = await create(app, "topup-1");

        expect((await post(app, { reference: "topup-1", amount_cents: 5000 })).status).toBe(200);
        expect((await post(app, { reference: "topup-1", amount_cents: 6000 })).status).toBe(409);
        expect((await post(app, { reference: "topup-2" })).status).toBe(400);
        const second = await create(app, "topup-3");
        await expect.poll(() => arrivals.length, PATIENCE).toBeGreaterThanOrEqual(2);
        await sleep(100);

        expect(arrivals.map((arrival) => eventOf(arrival).payment.id).sort()).toEqual([first.id, second.id].sort());
    });

    test("is not sent by an app that has no webhook settings", async () => {
        const request = vi.spyOn(globalThis, "fetch");

        await create(createApp(), "topup-1");
        await sleep(50);

        expect(request).not.toHaveBeenCalled();
        expect(lines).toEqual([]);
    });
});

describe("the retries of a webhook", () => {
    test.each<[string, Answer, Record<string, unknown>]>([
        ["answers 500", 500, { status: 500 }],
        ["answers with a redirect, which is not followed", 302, { status: 302 }],
        ["never answers", "never", { reason: "timeout" }],
    ])("go on to 4 attempts and give up when the receiver %s", async (_name, answer, outcome) => {
        const { url, arrivals } = await receiver(() => answer);
        const app = operator(url, FAST, { now: tickingClock() });

        const payment = await create(app, "topup-1");
        await expect.poll(messages, PATIENCE).toContain("webhook gave up");
        await sleep(150);

        expect(arrivals.map((arrival) => arrival.url)).toEqual(Array(4).fill("/webhooks"));
        expect(new Set(arrivals.map((arrival) => arrival.body)).size).toBe(1);
        // Each attempt reads the clock when it is sent, so no two have one timestamp.
        const timestamps = arrivals.map(signedAt);
        expect(new Set(timestamps).size).toBe(4);
        expect(timestamps).toEqual([...timestamps].sort((a, b) => a - b));
        const ids = { event_id: eventOf(arrivals[0]!).event_id, payment_id: payment.id };
        const failed = (attempt: number) => [
            "webhook attempt failed",
            { ...ids, attempt, duration_ms: expect.any(Number) as number, ...outcome },
        ];
        expect(lines).toEqual([
            failed(1),
            failed(2),
            failed(3),
            failed(4),
            ["webhook gave up", { ...ids, attempt: 4 }],
        ]);
    });

    test("go on to 4 attempts and give up when nothing listens at the URL", async () => {
        const server = createServer();
        const url = await listen(server);
        server.close();
        await once(server, "close");
        const app = operator(url, FAST);

        await create(app, "topup-1");
        await expect.poll(messages, PATIENCE).toContain("webhook gave up");

        expect(messages()).toEqual([...Array<string>(4).fill("webhook attempt failed"), "webhook gave up"]);
        expect(lines.slice(0, 4).map(([, fields]) => fields.reason)).toEqual(Array(4).fill("ECONNREFUSED"));
    });

    test("log no secret, signature, header or URL", async () => {
        const { url } = await receiver(() => 500);
        const app = operator(url, FAST);

        await create(app, "topup-1");
        await expect.poll(messages, PATIENCE).toContain("webhook gave up");

        const logged = JSON.stringify(lines);
        expect(logged).not.toContain(SECRET);
        expect(logged).not.toContain(new URL(url).host);
        expect(logged).not.toMatch(/v1=|[0-9a-f]{64}|signature|headers/i);
    });

    test("stop at the first 2xx answer", async () => {
        const { url, arrivals } = await receiver((_body, earlier) => (earlier === 0 ? 500 : 200));
        const app = operator(url, FAST);

        await create(app, "topup-1");
        await expect.poll(messages, PATIENCE).toContain("webhook delivered");
        await sleep(150);

        expect(arrivals).toHaveLength(2);
        expect(messages()).toEqual(["webhook attempt failed", "webhook delivered"]);
        expect(lines.map(([, fields]) => fields.attempt)).toEqual([1, 2]);
    });

    test.each([201, 204, 299])("are not needed after a %i answer", async (status) => {
        const { url, arrivals } = await receiver(() => status);
        const app = operator(url, FAST);

        await create(app, "topup-1");
        await expect.poll(messages, PATIENCE).toContain("webhook delivered");
        await sleep(100);

        expect(arrivals).toHaveLength(1);
    });

    test("each wait their delay from the moment the failed attempt ended", async () => {
        const { url, arrivals } = await receiver(() => ({ status: 500, afterMs: 100 }));
        const app = operator(url, { WEBHOOK_TIMEOUT_MS: "2000", WEBHOOK_RETRY_DELAYS_MS: "60,120" });

        await create(app, "topup-1");
        await expect.poll(messages, PATIENCE).toContain("webhook gave up");

        expect(arrivals).toHaveLength(3);
        // A timer of Node can fire a millisecond early.
        expect(arrivals[1]!.arrivedAt - arrivals[0]!.answeredAt!).toBeGreaterThanOrEqual(58);
        expect(arrivals[2]!.arrivedAt - arrivals[1]!.answeredAt!).toBeGreaterThanOrEqual(118);
    });

    test("never delay the answer to the create request", async () => {
        const { url, arrivals } = await receiver(() => "never");
        const app = operator(url, FAST);

        await create(app, "topup-1");

        // The first attempt has not ended: it is still waiting for the receiver.
        expect(lines).toEqual([]);
        await expect.poll(() => arrivals.length, PATIENCE).toBe(1);
    });
});

describe("POST /reset", () => {
    test("cancels the waiting retry and the request in flight, and later payments are sent", async () => {
        const { url, arrivals } = await receiver((body) =>
            body.includes("topup-held") ? "never" : body.includes("topup-after") ? 200 : 500,
        );
        const app = operator(url, { WEBHOOK_RETRY_DELAYS_MS: "200,200,200" });
        await create(app, "topup-waiting");
        await expect.poll(messages, PATIENCE).toEqual(["webhook attempt failed"]);
        await create(app, "topup-held");
        await expect.poll(() => arrivals.length, PATIENCE).toBe(2);
        lines = [];

        expect((await reset(app)).status).toBe(204);
        await expect.poll(() => arrivals[1]!.dropped, PATIENCE).toBe(true);
        await sleep(1_000);

        expect(arrivals).toHaveLength(2);
        expect(lines).toEqual([]);

        const later = await create(app, "topup-after");
        await expect.poll(messages, PATIENCE).toEqual(["webhook delivered"]);
        expect(eventOf(arrivals[2]!).payment.id).toBe(later.id);
    });
});

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

interface Arrival {
    method: string;
    url: string;
    headers: IncomingHttpHeaders;
    body: string;
    /** When the receiver answered, and undefined while it holds the request. */
    answeredAt?: number;
    arrivedAt: number;
    /** The connection went away before the receiver answered. */
    dropped: boolean;
}

/** The status to answer with, after a wait, or no answer at all. */
type Answer = number | { status: number; afterMs: number } | "never";
