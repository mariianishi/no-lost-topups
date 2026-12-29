import { createHmac } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import { createTally, send, signatureOf } from "../requests.js";

afterEach(() => {
    vi.restoreAllMocks();
});

test("a 5xx answer is counted, and another answer is not", async () => {
    vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(new Response("down", { status: 503 }))
        .mockResolvedValueOnce(new Response("no", { status: 401 }));
    const tally = createTally();

    const failed = await send(tally, "http://127.0.0.1:1/");
    const refused = await send(tally, "http://127.0.0.1:1/");

    expect(failed).toMatchObject({ status: 503, body: "down" });
    expect(refused.status).toBe(401);
    expect(tally).toEqual({ serverErrors: 1, unanswered: 0 });
});

test("a request with no answer is counted, and takes for ever", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    const tally = createTally();

    const answer = await send(tally, "http://127.0.0.1:1/");

    expect(answer).toEqual({ status: undefined, body: "", ms: Number.POSITIVE_INFINITY });
    expect(tally).toEqual({ serverErrors: 0, unanswered: 1 });
});

test("a webhook is signed with its sending time and the placeholder secret of .env.example", () => {
    const expected = createHmac("sha256", "local-only-webhook-secret").update("1000.{}").digest("hex");

    expect(signatureOf("{}", new Date(1_000_500))).toBe(`t=1000,v1=${expected}`);
});
