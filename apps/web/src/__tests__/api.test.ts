import { afterEach, describe, expect, test, vi } from "vitest";
import { call, callScenario, put } from "../api";

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

/** Makes every request of the page get this. */
function stubFetch(respond: (url: string, init: RequestInit) => Promise<Response>) {
    const fetch = vi.fn(respond);
    vi.stubGlobal("fetch", fetch);
    return fetch;
}

describe("a call to the store", () => {
    test("goes to /api on the origin of the page, with the body as JSON", async () => {
        const fetch = stubFetch(() => Promise.resolve(Response.json({ id: "a" }, { status: 201 })));

        expect(await call("/orders", { catalog_item_id: "x" })).toEqual({ status: 201, body: { id: "a" } });
        expect(fetch).toHaveBeenCalledWith(
            "/api/orders",
            expect.objectContaining({
                method: "POST",
                headers: { "content-type": "application/json" },
                body: `{"catalog_item_id":"x"}`,
            }),
        );
    });

    test("without a body is a GET", async () => {
        const fetch = stubFetch(() => Promise.resolve(Response.json({ items: [] })));

        await call("/catalog");

        expect(fetch).toHaveBeenCalledWith("/api/catalog", expect.objectContaining({ method: "GET" }));
    });

    test("that changes something is a PUT", async () => {
        const fetch = stubFetch(() => Promise.resolve(Response.json({ enabled: true })));

        await put("/reconciliation/schedule", { enabled: true });

        expect(fetch).toHaveBeenCalledWith(
            "/api/reconciliation/schedule",
            expect.objectContaining({ method: "PUT", body: `{"enabled":true}` }),
        );
    });

    test("to the mock operator reaches only its scenario, on the origin of the page", async () => {
        const fetch = stubFetch(() => Promise.resolve(Response.json({ scenario: "drop" })));

        await callScenario();
        await callScenario({ scenario: "drop", delay_seconds: 5 });

        expect(fetch).toHaveBeenNthCalledWith(1, "/operator/scenario", expect.objectContaining({ method: "GET" }));
        expect(fetch).toHaveBeenNthCalledWith(
            2,
            "/operator/scenario",
            expect.objectContaining({ method: "PUT", body: `{"scenario":"drop","delay_seconds":5}` }),
        );
    });

    test("gives the status of a refusal, whatever its body", async () => {
        stubFetch(() => Promise.resolve(new Response("<html>", { status: 503 })));

        expect(await call("/topups", {})).toEqual({ status: 503 });
    });

    test("has no answer on a network error", async () => {
        stubFetch(() => Promise.reject(new TypeError("Failed to fetch")));

        expect(await call("/topups", {})).toBeUndefined();
    });

    test("has no answer when a success cannot be read", async () => {
        stubFetch(() => Promise.resolve(new Response("cut off", { status: 201 })));

        expect(await call("/topups", {})).toBeUndefined();
    });

    test("gives up after 10 s", async () => {
        const giveUp = new AbortController();
        const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(giveUp.signal);
        stubFetch(
            (_url, { signal }) =>
                new Promise((_resolve, reject) => {
                    signal!.addEventListener("abort", () => reject(new Error("aborted")));
                }),
        );

        const answer = call("/topups", {});
        giveUp.abort();

        expect(await answer).toBeUndefined();
        expect(timeout).toHaveBeenCalledWith(10_000);
    });
});
