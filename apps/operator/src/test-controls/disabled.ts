import { Hono } from "hono";

/** What answers when the controls are off: every test-only route is not found. */
export function testControlsOff(): Hono {
    const app = new Hono();

    app.all("/*", (context) => context.json({ error: "not_found" }, 404));

    return app;
}
