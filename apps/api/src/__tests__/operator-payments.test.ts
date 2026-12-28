import { logger } from "@no-lost-topups/shared/logger";
import { afterEach, expect, test, vi } from "vitest";
import { createOperatorPayment } from "../operator-payments.js";

afterEach(() => {
    vi.restoreAllMocks();
});

test("by default the operator is called 3 times, with 2000 ms for each attempt", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    const timeout = vi.spyOn(AbortSignal, "timeout");
    vi.spyOn(logger, "warn").mockImplementation(() => logger);

    const payment = await createOperatorPayment("http://127.0.0.1:1", {
        reference: "topup-1",
        amount_cents: 5000,
    });

    expect(payment._unsafeUnwrapErr()).toBe("operator_unavailable");
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(timeout.mock.calls).toEqual([[2000], [2000], [2000]]);
});
