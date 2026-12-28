import { logger } from "@no-lost-topups/shared/logger";
import type { Hono } from "hono";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createApp } from "../../app.js";
import type { Payment, PaymentPage } from "../store.js";

const START = "2026-12-28T10:00:00.000Z";
const LATER = "2026-12-28T10:00:00.001Z";

afterEach(() => {
    vi.restoreAllMocks();
});

/** An operator of its own, with a clock that the test sets. */
function operator(): { app: Hono; setClock: (time: string) => void } {
    let time = START;
    return {
        app: createApp({ now: () => new Date(time) }),
        setClock: (next) => {
            time = next;
        },
    };
}

async function postRaw(app: Hono, body: string): Promise<Response> {
    return app.request("/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
    });
}

function post(app: Hono, body: unknown): Promise<Response> {
    return postRaw(app, JSON.stringify(body));
}

async function create(app: Hono, reference: string, amount = 5000): Promise<Payment> {
    const response = await post(app, { reference, amount_cents: amount });
    expect(response.status).toBe(201);
    return (await response.json()) as Payment;
}

async function list(app: Hono, query = ""): Promise<PaymentPage> {
    const response = await app.request(`/payments${query}`);
    expect(response.status).toBe(200);
    return (await response.json()) as PaymentPage;
}

const references = (page: PaymentPage) => page.payments.map((payment) => payment.reference);

describe("POST /payments", () => {
    test("creates a succeeded USD payment with its own id", async () => {
        const { app } = operator();

        const payment = await create(app, "topup-1");

        expect(payment).toEqual({
            id: expect.any(String) as string,
            reference: "topup-1",
            amount_cents: 5000,
            currency: "USD",
            status: "succeeded",
            created_at: START,
        });
        expect(payment.id).not.toBe("topup-1");
        expect((await create(app, "topup-2")).id).not.toBe(payment.id);
    });

    test("returns the same payment for the same reference", async () => {
        const { app, setClock } = operator();
        const payment = await create(app, "topup-1");
        setClock(LATER);

        const repeated = await post(app, { reference: "topup-1", amount_cents: 5000 });

        expect(repeated.status).toBe(200);
        expect(await repeated.json()).toEqual(payment);
    });

    test("two posts at once with one reference create one payment", async () => {
        const { app } = operator();
        const body = { reference: "topup-1", amount_cents: 5000 };

        const responses = await Promise.all([post(app, body), post(app, body)]);

        expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
        const [first, second] = (await Promise.all(responses.map((response) => response.json()))) as Payment[];
        expect(first!.id).toBe(second!.id);
        expect((await list(app)).payments).toEqual([first]);
    });

    test("the same reference with another amount is a conflict", async () => {
        const { app } = operator();
        const payment = await create(app, "topup-1");

        const response = await post(app, { reference: "topup-1", amount_cents: 6000 });

        expect(response.status).toBe(409);
        expect(await response.json()).toEqual({ error: "reference_conflict" });
        expect((await list(app)).payments).toEqual([payment]);
    });

    test.each([
        ["that is not JSON", "reference=topup-1&amount_cents=5000"],
        ["that is empty", ""],
        ["that is null", "null"],
        ["that is an array", "[]"],
        ["without a reference", '{"amount_cents":5000}'],
        ["with an empty reference", '{"reference":"","amount_cents":5000}'],
        ["with a reference that is a number", '{"reference":1,"amount_cents":5000}'],
        ["without amount_cents", '{"reference":"topup-1"}'],
        ["with amount_cents 0", '{"reference":"topup-1","amount_cents":0}'],
        ["with amount_cents -1", '{"reference":"topup-1","amount_cents":-1}'],
        ["with amount_cents 1.5", '{"reference":"topup-1","amount_cents":1.5}'],
        ['with amount_cents "5000"', '{"reference":"topup-1","amount_cents":"5000"}'],
        ["with amount_cents 2147483648", '{"reference":"topup-1","amount_cents":2147483648}'],
    ])("refuses a body %s, and creates nothing", async (_name, body) => {
        const { app } = operator();

        const response = await postRaw(app, body);

        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: "invalid_request" });
        expect((await list(app)).payments).toEqual([]);
    });

    test.each([1, 2147483647])("accepts amount_cents %i", async (amount) => {
        const { app } = operator();

        expect((await create(app, "topup-1", amount)).amount_cents).toBe(amount);
    });

    test("logs the id and the reference of a new payment, once", async () => {
        const info = vi.spyOn(logger, "info");
        const { app } = operator();

        const payment = await create(app, "topup-1");
        await post(app, { reference: "topup-1", amount_cents: 5000 });

        expect(info.mock.calls).toEqual([["payment created", { id: payment.id, reference: "topup-1" }]]);
    });
});

describe("GET /payments/{id}", () => {
    test("returns the payment", async () => {
        const { app } = operator();
        const payment = await create(app, "topup-1");

        const response = await app.request(`/payments/${payment.id}`);

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(payment);
    });

    test.each(["unknown", "topup-1"])("answers 404 for the unknown id %s", async (id) => {
        const { app } = operator();
        await create(app, "topup-1");

        const response = await app.request(`/payments/${id}`);

        expect(response.status).toBe(404);
        expect(await response.json()).toEqual({ error: "not_found" });
    });
});

describe("GET /payments", () => {
    test("is empty at first", async () => {
        expect(await list(operator().app)).toEqual({ payments: [], next_cursor: null });
    });

    test("pages by creation order, also for payments of one moment", async () => {
        const { app } = operator();
        for (const reference of ["first", "second", "third"]) await create(app, reference);

        const page = await list(app, "?limit=2");
        expect(references(page)).toEqual(["first", "second"]);
        expect(page.next_cursor).toEqual(expect.any(String));

        await create(app, "fourth");
        const rest = await list(app, `?limit=2&cursor=${page.next_cursor}`);
        expect(references(rest)).toEqual(["third", "fourth"]);
        expect(rest.next_cursor).toBeNull();
    });

    test("goes on in creation order when the clock went back", async () => {
        const { app, setClock } = operator();
        setClock(LATER);
        await create(app, "first");
        setClock(START);
        await create(app, "second");

        const page = await list(app, "?limit=1");
        expect(references(page)).toEqual(["first"]);
        expect(references(await list(app, `?limit=1&cursor=${page.next_cursor}`))).toEqual(["second"]);
    });

    test("since= includes the payments of that moment and later, and no earlier one", async () => {
        const { app, setClock } = operator();
        await create(app, "earlier");
        setClock(LATER);
        await create(app, "later");

        expect(references(await list(app, `?since=${LATER}`))).toEqual(["later"]);
        expect(references(await list(app, `?since=${START}`))).toEqual(["earlier", "later"]);
    });

    test("since= takes a time zone offset", async () => {
        const { app, setClock } = operator();
        await create(app, "earlier");
        setClock(LATER);
        await create(app, "later");
        const since = encodeURIComponent("2026-12-28T12:00:00.001+02:00");

        expect(references(await list(app, `?since=${since}`))).toEqual(["later"]);
    });

    test("reference= returns only the payment of that reference", async () => {
        const { app } = operator();
        await create(app, "topup-1");
        const payment = await create(app, "topup 2&3");

        expect(await list(app, `?reference=${encodeURIComponent("topup 2&3")}`)).toEqual({
            payments: [payment],
            next_cursor: null,
        });
        expect(await list(app, "?reference=unknown")).toEqual({ payments: [], next_cursor: null });
    });

    test("reference, since, limit and cursor work together", async () => {
        const { app, setClock } = operator();
        await create(app, "earlier");
        setClock(LATER);
        await create(app, "first");
        await create(app, "second");

        const page = await list(app, `?since=${LATER}&limit=1`);
        expect(references(page)).toEqual(["first"]);
        const rest = await list(app, `?since=${LATER}&limit=1&cursor=${page.next_cursor}`);
        expect(references(rest)).toEqual(["second"]);
        expect(rest.next_cursor).toBeNull();

        expect(references(await list(app, `?since=${LATER}&reference=earlier`))).toEqual([]);
        expect(references(await list(app, `?reference=second&limit=1`))).toEqual(["second"]);
        expect((await list(app, `?reference=first&cursor=${page.next_cursor}`)).payments).toEqual([]);
    });

    test("has no next_cursor when the last page is full", async () => {
        const { app } = operator();
        await create(app, "first");
        await create(app, "second");

        expect((await list(app, "?limit=2")).next_cursor).toBeNull();
    });

    test("returns 50 payments without a limit, and up to 100 with one", async () => {
        const { app } = operator();
        for (let index = 0; index < 51; index += 1) await create(app, `topup-${index}`);

        const page = await list(app);
        expect(page.payments).toHaveLength(50);
        expect(page.next_cursor).toEqual(expect.any(String));
        expect((await list(app, "?limit=100")).payments).toHaveLength(51);
    });

    test.each([
        "limit=0",
        "limit=101",
        "limit=x",
        "limit=1.5",
        "limit=",
        "since=yesterday",
        "since=",
        "since=2026",
        "since=2026-12-28",
        "since=2026-12-28T10:00:00",
        "cursor=abc",
        "cursor=",
        "reference=",
    ])("refuses %s", async (query) => {
        const { app } = operator();

        const response = await app.request(`/payments?${query}`);

        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: "invalid_request" });
    });
});

describe("POST /reset", () => {
    test("removes every payment, and the reference can be used again", async () => {
        const { app } = operator();
        const payment = await create(app, "topup-1");

        const response = await app.request("/reset", { method: "POST" });

        expect(response.status).toBe(204);
        expect(await response.text()).toBe("");
        expect((await app.request(`/payments/${payment.id}`)).status).toBe(404);
        expect(await list(app)).toEqual({ payments: [], next_cursor: null });
        expect((await create(app, "topup-1", 6000)).id).not.toBe(payment.id);
    });

    test("logs how many payments it removed", async () => {
        const { app } = operator();
        await create(app, "topup-1");
        await create(app, "topup-2");
        const info = vi.spyOn(logger, "info");

        await app.request("/reset", { method: "POST" });
        await app.request("/reset", { method: "POST" });

        expect(info.mock.calls).toEqual([
            ["operator reset", { count: 2 }],
            ["operator reset", { count: 0 }],
        ]);
    });

    test("a cursor from before a reset skips no later payment", async () => {
        const { app } = operator();
        await create(app, "first");
        await create(app, "second");
        const { next_cursor } = await list(app, "?limit=1");
        await app.request("/reset", { method: "POST" });

        await create(app, "third");

        expect(references(await list(app, `?cursor=${next_cursor}`))).toEqual(["third"]);
    });
});
