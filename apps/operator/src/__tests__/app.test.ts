import { expect, test } from "vitest";
import { createApp } from "../app.js";

test("GET /health answers 200", async () => {
    const response = await createApp().request("/health");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
});
