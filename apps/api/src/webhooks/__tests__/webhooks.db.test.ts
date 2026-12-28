import { logger } from "@no-lost-topups/shared/logger";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp, type AppOptions } from "../../app.js";
import type { Database } from "../../db/connection.js";
import { resetDatabase } from "../../db/reset.js";
import { APP_ROLE } from "../../db/roles.js";
import { connectAsApp, connectAsOwner } from "../../db/test-support/test-database.js";
import { processEvent } from "../process-event.js";
import { sweepEvents } from "../processor.js";
import {
    addEvent,
    addTopup,
    eventOf,
    eventRows,
    lockTopupRow,
    logged,
    NOW,
    SECRET,
    SETTINGS,
    settled,
    signatureOf,
    silenceLogger,
    topupOf,
    type TopupRow,
} from "../test-support/webhook-fixtures.js";
import { ledgerRows } from "./test-support/ledger-rows.js";

// The app runs as store_app. The owner empties the tables, and locks or revokes what a test needs.
let sql: Database;
let owner: Database;

beforeAll(async () => {
    sql = await connectAsApp();
    owner = await connectAsOwner();
});

beforeEach(async () => {
    (await resetDatabase(owner))._unsafeUnwrap();
    silenceLogger();
});

afterEach(() => {
    vi.restoreAllMocks();
});

afterAll(async () => {
    (await resetDatabase(owner))._unsafeUnwrap();
    await sql.end();
    await owner.end();
});

/** Sends the body to an app of its own, with the header unless it is null. */
async function send(body: string | Buffer, header: string | null, options: Partial<AppOptions> = {}) {
    const app = createApp({
        database: sql,
        operatorUrl: "http://127.0.0.1:1",
        webhook: SETTINGS,
        now: () => NOW,
        ...options,
    });
    const response = await app.request("/webhooks", {
        method: "POST",
        headers: { "content-type": "application/json", ...(header !== null && { "operator-signature": header }) },
        body: typeof body === "string" ? body : new Uint8Array(body),
    });
    return { status: response.status, body: await response.json() };
}

const deliver = (event: unknown, options?: Partial<AppOptions>) => {
    const body = JSON.stringify(event);
    return send(body, signatureOf(body), options);
};

const RECEIVED = { status: 200, body: { received: true } };
const REJECTED = { status: 401, body: { error: "invalid_signature" } };

const sha256 = (body: string | Buffer) => `sha256:${createHash("sha256").update(body).digest("hex")}`;

const someText: unknown = expect.any(String);
const aNumber: unknown = expect.any(Number);

/** Everything the logger was given, as one text. */
const everyLine = () =>
    JSON.stringify([logger.info, logger.warn, logger.error].map((method) => vi.mocked(method).mock.calls));

describe("the signature of a webhook", () => {
    const changed = (header: string) => header.replace(/.$/, (last) => (last === "0" ? "1" : "0"));

    test.each<[string, (body: string) => string | null, string]>([
        ["no header", () => null, "missing_signature"],
        ["an empty header", () => "", "missing_signature"],
        ["a header without t", (body) => signatureOf(body).replace(/^t=\d+,/, ""), "malformed_signature"],
        ["a header without v1", (body) => signatureOf(body).replace(/,v1=.*/, ""), "malformed_signature"],
        ["a t that is no number", (body) => signatureOf(body).replace(/^t=\d+/, "t=now"), "malformed_signature"],
        ["a short v1", (body) => signatureOf(body).slice(0, -2), "malformed_signature"],
        ["a v1 that is not hex", (body) => signatureOf(body).replace(/.$/, "z"), "malformed_signature"],
        ["a second v1", (body) => `${signatureOf(body)},v1=00`, "malformed_signature"],
        ["another secret", (body) => signatureOf(body, { secret: "test-only-other-secret" }), "wrong_signature"],
        ["a changed signature", (body) => changed(signatureOf(body)), "wrong_signature"],
        ["a changed body", (body) => signatureOf(body.replace("5000", "4000")), "wrong_signature"],
        ["a t 301 s past", (body) => signatureOf(body, { offsetSeconds: -301 }), "stale_timestamp"],
        ["a t 301 s ahead", (body) => signatureOf(body, { offsetSeconds: 301 }), "stale_timestamp"],
    ])("%s gets 401, saves nothing and changes nothing", async (_name, header, reason) => {
        const topup = await addTopup(sql);
        const event = eventOf(topup);
        const body = JSON.stringify(event);
        const sent = header(body);

        const response = await send(body, sent);

        expect(response).toEqual(REJECTED);
        expect(await eventRows(owner)).toEqual([]);
        expect(await topupOf(owner, topup.id)).toEqual(topup);
        expect(await ledgerRows(owner)).toEqual([]);
        expect(logged("warn", "webhook rejected")).toEqual([
            { reason, event_id: event.event_id, topup_id: topup.id, duration_ms: aNumber },
        ]);
        expect(everyLine()).not.toContain(SECRET);
        expect(everyLine()).not.toMatch(/[0-9a-f]{64}/);
        expect(everyLine()).not.toContain("amount_cents");
    });

    test.each([-300, 300])("a t of %i s from the clock gets 200", async (offsetSeconds) => {
        const body = JSON.stringify(eventOf(await addTopup(sql)));

        const response = await send(body, signatureOf(body, { offsetSeconds }));

        expect(response).toEqual(RECEIVED);
        await settled(owner);
        expect(await ledgerRows(owner)).toHaveLength(1);
    });

    test("the signature is checked over the bytes received, whatever their spacing", async () => {
        const topup = await addTopup(sql);
        const body = JSON.stringify(eventOf(topup), undefined, 4);

        const response = await send(body, signatureOf(body));

        expect(response).toEqual(RECEIVED);
        await settled(owner);
        expect(await eventRows(owner)).toMatchObject([{ payload: body, processing_state: "processed" }]);
    });
});

describe("saving a webhook", () => {
    test("the event is saved with its payment and logged, with no secret, signature or body", async () => {
        const topup = await addTopup(sql);
        const event = eventOf(topup);

        const response = await deliver(event);

        expect(response).toEqual(RECEIVED);
        await settled(owner);
        expect(await eventRows(owner)).toMatchObject([
            {
                event_id: event.event_id,
                operator_operation_id: event.payment.id,
                payload: JSON.stringify(event),
                processing_state: "processed",
                attempts: 0,
                last_error: null,
                processed_at: NOW,
            },
        ]);
        expect(logged("info", "webhook received")).toEqual([
            { event_id: event.event_id, topup_id: topup.id, duplicate: false, duration_ms: aNumber },
        ]);
        await vi.waitFor(() =>
            expect(logged("info", "webhook processed")).toEqual([
                { event_id: event.event_id, topup_id: topup.id, duration_ms: aNumber },
            ]),
        );
        expect(everyLine()).not.toContain(SECRET);
        expect(everyLine()).not.toMatch(/[0-9a-f]{64}/);
        expect(everyLine()).not.toContain("amount_cents");
    });

    test("one event twice at once gives one row and one credit", async () => {
        const event = eventOf(await addTopup(sql));

        const responses = await Promise.all([deliver(event), deliver(event)]);

        expect(responses).toEqual([RECEIVED, RECEIVED]);
        await settled(owner);
        expect(await eventRows(owner)).toHaveLength(1);
        expect(await ledgerRows(owner)).toHaveLength(1);
        expect(logged("info", "webhook received")).toContainEqual(expect.objectContaining({ duplicate: true }));
    });

    test("the answer is 200 while the row of the top-up is locked", async () => {
        const topup = await addTopup(sql);
        const release = await lockTopupRow(owner, topup.id);

        const response = await deliver(eventOf(topup));

        // The event is committed, and its processing waits for the lock.
        const whileLocked = await eventRows(owner);
        await release();
        expect(response).toEqual(RECEIVED);
        expect(whileLocked).toMatchObject([{ processing_state: "pending" }]);
        await settled(owner);
        expect(await topupOf(owner, topup.id)).toMatchObject({ status: "confirmed" });
    });

    test("a closed pool gives 500, and the log holds no body", async () => {
        const ended = await connectAsApp();
        await ended.end();
        const event = eventOf({ id: randomUUID(), amount_cents: 5000 });

        const response = await deliver(event, { database: ended });

        expect(response).toEqual({ status: 500, body: { error: "internal_error" } });
        expect(logged("error", "webhook not saved")).toEqual([
            { event_id: event.event_id, reason: someText, duration_ms: aNumber },
        ]);
        expect(everyLine()).not.toContain("amount_cents");
    });
});

describe("a signed webhook that cannot be read", () => {
    const paymentless = (eventId: unknown) => JSON.stringify({ event_id: eventId });

    test.each<[string, string | Buffer]>([
        ["is not JSON", "status=succeeded"],
        ["is empty", ""],
        ["is null", "null"],
        ["is a list", "[]"],
        ["holds a NUL byte", Buffer.from('{"event_id":"a\0b"}')],
        ["is not UTF-8", Buffer.from([0xff, 0xfe, 0x00])],
        ["has no event_id", "{}"],
        ["has a number as event_id", paymentless(5)],
        ["has an empty event_id", paymentless("")],
        ["has an event_id with a NUL", paymentless("a\u0000b")],
        ["has an event_id with half a character", paymentless("a\ud800")],
        ["has an event_id of 201 characters", paymentless("e".repeat(201))],
    ])("that %s gets 200, and is saved as invalid under the hash of its body", async (_name, body) => {
        const topup = await addTopup(sql);

        const response = await send(body, signatureOf(body));

        expect(response).toEqual(RECEIVED);
        expect(await eventRows(owner)).toMatchObject([
            {
                event_id: sha256(body),
                operator_operation_id: null,
                processing_state: "invalid",
                last_error: "no readable event_id",
                processed_at: null,
            },
        ]);
        expect(await topupOf(owner, topup.id)).toEqual(topup);
        expect(logged("error", "webhook invalid")).toEqual([
            { event_id: sha256(body), reason: "no readable event_id" },
        ]);
    });

    test.each<[string, Record<string, unknown>]>([
        ["a status of refunded", { status: "refunded" }],
        ["no payment id", { id: undefined }],
        ["a payment id with a NUL", { id: "a\u0000b" }],
        ["a payment id of 10000 characters", { id: "p".repeat(10_000) }],
        ["no reference", { reference: undefined }],
        ["an amount of 0", { amount_cents: 0 }],
        ["an amount of 1.5", { amount_cents: 1.5 }],
        ["an amount as text", { amount_cents: "5000" }],
        ["an amount that no top-up can hold", { amount_cents: 2_147_483_648 }],
        ["a currency in lower case", { currency: "usd" }],
    ])("with %s gets 200, turns invalid at once and changes no top-up", async (_name, changes) => {
        const topup = await addTopup(sql);
        const event = eventOf(topup, changes);

        const response = await deliver(event);

        expect(response).toEqual(RECEIVED);
        await settled(owner);
        expect(await eventRows(owner)).toMatchObject([
            { event_id: event.event_id, processing_state: "invalid", attempts: 0, processed_at: null },
        ]);
        expect(await topupOf(owner, topup.id)).toEqual(topup);
        expect(await ledgerRows(owner)).toEqual([]);
        await vi.waitFor(() =>
            expect(logged("error", "webhook invalid")).toEqual([{ event_id: event.event_id, reason: someText }]),
        );
        // The reason names the field, and holds nothing of what was sent.
        expect(everyLine()).not.toContain("refunded");
    });

    test("a field that the store does not know is ignored", async () => {
        const event = { ...eventOf(await addTopup(sql), { fee: 10 }), type: "payment.succeeded" };

        await deliver(event);

        await settled(owner);
        expect(await ledgerRows(owner)).toHaveLength(1);
    });
});

describe("what an event does to a top-up of 5000 cents", () => {
    const pending: Partial<TopupRow> = {};
    const amountMismatch: Partial<TopupRow> = { status_reason: "amount_mismatch" };
    const currencyMismatch: Partial<TopupRow> = { status_reason: "currency_mismatch" };
    const failed: Partial<TopupRow> = { status: "failed", status_reason: "operator_declined" };
    const confirmed: Partial<TopupRow> = { status: "confirmed" };

    test.each<[string, Partial<TopupRow>]>([
        ["pending", pending],
        ["pending with amount_mismatch", amountMismatch],
        ["pending with currency_mismatch", currencyMismatch],
    ])("a matching succeeded event confirms a %s one and credits it once", async (_name, before) => {
        const topup = await addTopup(sql, before);

        await deliver(eventOf(topup));

        await settled(owner);
        expect(await topupOf(owner, topup.id)).toEqual({
            ...topup,
            status: "confirmed",
            status_reason: null,
            operator_operation_id: `payment-of-${topup.id}`,
        });
        expect(await ledgerRows(owner)).toEqual([{ topup_id: topup.id, amount_cents: 5000, source: "webhook" }]);
        expect(await eventRows(owner)).toMatchObject([{ processing_state: "processed" }]);
        expect(logged("warn", "webhook not credited")).toEqual([]);
    });

    test.each<[string, Partial<TopupRow>, Record<string, unknown>, Partial<TopupRow>, string]>([
        ["failed, pending", pending, { status: "failed" }, failed, "operator_declined"],
        ["failed, amount_mismatch", amountMismatch, { status: "failed" }, failed, "operator_declined"],
        ["processing, pending", pending, { status: "processing" }, {}, "processing"],
        ["processing, amount_mismatch", amountMismatch, { status: "processing" }, {}, "processing"],
        ["6000, pending", pending, { amount_cents: 6000 }, amountMismatch, "amount_mismatch"],
        ["4000, currency_mismatch", currencyMismatch, { amount_cents: 4000 }, amountMismatch, "amount_mismatch"],
        ["EUR, pending", pending, { currency: "EUR" }, currencyMismatch, "currency_mismatch"],
        [
            "EUR with 6000, pending",
            pending,
            { currency: "EUR", amount_cents: 6000 },
            currencyMismatch,
            "currency_mismatch",
        ],
    ])("an event of %s credits nothing and logs a line", async (_name, before, changes, after, reason) => {
        const topup = await addTopup(sql, before);
        const event = eventOf(topup, changes);

        await deliver(event);

        await settled(owner);
        expect(await topupOf(owner, topup.id)).toEqual({
            ...topup,
            ...after,
            operator_operation_id: `payment-of-${topup.id}`,
        });
        expect(await ledgerRows(owner)).toEqual([]);
        expect(await eventRows(owner)).toMatchObject([{ processing_state: "processed" }]);
        await vi.waitFor(() =>
            expect(logged("warn", "webhook not credited")).toEqual([
                { event_id: event.event_id, topup_id: topup.id, reason },
            ]),
        );
    });

    test.each<[string, Partial<TopupRow>, Record<string, unknown>, string]>([
        ["succeeded on a failed one", failed, {}, "topup_failed"],
        ["succeeded on a confirmed one", confirmed, {}, "topup_confirmed"],
        ["failed on a confirmed one", confirmed, { status: "failed" }, "topup_confirmed"],
        ["processing on a confirmed one", confirmed, { status: "processing" }, "topup_confirmed"],
        ["6000 on a confirmed one", confirmed, { amount_cents: 6000 }, "topup_confirmed"],
        ["another payment than the recorded one", { operator_operation_id: "payment-recorded" }, {}, "other_payment"],
    ])("%s changes no status and no ledger, and logs a line", async (_name, before, changes, reason) => {
        const topup = await addTopup(sql, before);
        const entries = await ledgerRows(owner);
        const event = eventOf(topup, changes);

        await deliver(event);

        await settled(owner);
        expect(await topupOf(owner, topup.id)).toEqual(topup);
        expect(await ledgerRows(owner)).toEqual(entries);
        expect(await eventRows(owner)).toMatchObject([{ processing_state: "processed" }]);
        await vi.waitFor(() =>
            expect(logged("warn", "webhook not credited")).toEqual([
                { event_id: event.event_id, topup_id: topup.id, reason },
            ]),
        );
    });

    test("a payment that is recorded on another top-up changes nothing, and logs a line", async () => {
        const holder = await addTopup(sql, { operator_operation_id: "payment-held" });
        const topup = await addTopup(sql);
        const event = eventOf(topup, { id: "payment-held" });

        await deliver(event);

        await settled(owner);
        expect(await topupOf(owner, topup.id)).toEqual(topup);
        expect(await topupOf(owner, holder.id)).toEqual(holder);
        expect(await ledgerRows(owner)).toEqual([]);
        expect(await eventRows(owner)).toMatchObject([{ processing_state: "processed", attempts: 0 }]);
        await vi.waitFor(() =>
            expect(logged("warn", "webhook not credited")).toEqual([
                { event_id: event.event_id, topup_id: topup.id, reason: "other_payment" },
            ]),
        );
    });

    test.each([["demo-topup-1"], ["00000000-0000-4000-8000-000000000000"], ["a\u0000b"]])(
        "a reference of %j, which is no top-up of ours, changes nothing and logs a line",
        async (reference) => {
            const topup = await addTopup(sql);
            const event = eventOf(topup, { reference });

            await deliver(event);

            await settled(owner);
            expect(await topupOf(owner, topup.id)).toEqual(topup);
            expect(await ledgerRows(owner)).toEqual([]);
            expect(await eventRows(owner)).toMatchObject([{ processing_state: "processed", attempts: 0 }]);
            await vi.waitFor(() =>
                expect(logged("warn", "webhook not credited")).toEqual([
                    { event_id: event.event_id, reason: "no_topup" },
                ]),
            );
        },
    );
});

describe("a top-up that the operator did not confirm", () => {
    test("is completed by its webhook after POST /topups answered 503", async () => {
        let calls = 0;
        const operator = createServer((_request, response) => {
            calls += 1;
            response.writeHead(500);
            response.end();
        });
        await new Promise<void>((resolve) => operator.listen(0, "127.0.0.1", resolve));
        const operatorUrl = `http://127.0.0.1:${(operator.address() as AddressInfo).port}`;
        const app = createApp({ database: sql, operatorUrl, webhook: SETTINGS, now: () => NOW });
        const data = { amount_cents: 5000, idempotency_key: randomUUID() };
        const create = () =>
            app.request("/topups", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(data),
            });

        expect((await create()).status).toBe(503);
        const [topup] = await owner<TopupRow[]> /* sql */ `select * from topup`;
        await deliver(eventOf(topup!));
        await settled(owner);
        calls = 0;
        const repeated = await create();

        operator.closeAllConnections();
        operator.close();
        expect(repeated.status).toBe(200);
        expect(await repeated.json()).toMatchObject({
            id: topup!.id,
            status: "confirmed",
            operator_operation_id: `payment-of-${topup!.id}`,
        });
        expect(calls).toBe(0);
        expect(await ledgerRows(owner)).toEqual([{ topup_id: topup!.id, amount_cents: 5000, source: "webhook" }]);
    });
});

describe("processing once", () => {
    test("two events of one payment, processed at once on two pools, give one credit", async () => {
        const topup = await addTopup(sql);
        const first = await addEvent(sql, eventOf(topup));
        const second = await addEvent(sql, eventOf(topup));
        const other = await connectAsApp();
        const release = await lockTopupRow(owner, topup.id);
        const options = { webhook: SETTINGS, now: () => NOW };

        const both = Promise.all([
            processEvent({ ...options, database: sql }, first),
            processEvent({ ...options, database: other }, second),
        ]);
        // Time for both to reach the lock.
        await sleep(200);
        await release();
        await both;
        await other.end();

        expect(await eventRows(owner)).toMatchObject([
            { processing_state: "processed", attempts: 0 },
            { processing_state: "processed", attempts: 0 },
        ]);
        expect(await ledgerRows(owner)).toEqual([{ topup_id: topup.id, amount_cents: 5000, source: "webhook" }]);
    });

    test("a refused ledger entry leaves the status unchanged, and a later attempt credits once", async () => {
        const topup = await addTopup(sql);
        let now = NOW;
        const options = { database: sql, webhook: SETTINGS, now: () => now };
        await owner /* sql */ `revoke insert on ledger_entry from ${owner(APP_ROLE)}`;
        try {
            await deliver(eventOf(topup));
            await vi.waitFor(async () => expect(await eventRows(owner)).toMatchObject([{ attempts: 1 }]), {
                timeout: 5_000,
            });

            expect(await topupOf(owner, topup.id)).toEqual(topup);
            expect(await ledgerRows(owner)).toEqual([]);
            expect(await eventRows(owner)).toMatchObject([
                { processing_state: "pending", last_error: expect.stringContaining("permission denied") as string },
            ]);
        } finally {
            await owner /* sql */ `grant insert on ledger_entry to ${owner(APP_ROLE)}`;
        }

        now = new Date(NOW.getTime() + 1_000);
        await sweepEvents(options);
        await sweepEvents(options);

        expect(await topupOf(owner, topup.id)).toMatchObject({ status: "confirmed" });
        expect(await ledgerRows(owner)).toEqual([{ topup_id: topup.id, amount_cents: 5000, source: "webhook" }]);
        expect(await eventRows(owner)).toMatchObject([{ processing_state: "processed", attempts: 1 }]);
    });
});
