import { Hono } from "hono";

export function getHealth(): Hono {
    const app = new Hono();

    app.get("/health", (context) => context.json({ status: "ok" }));

    return app;
}
