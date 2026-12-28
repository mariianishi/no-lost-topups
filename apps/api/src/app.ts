import { Hono } from "hono";
import { createTopupRoutes, type TopupOptions } from "./topups.js";

export function createApp(options: AppOptions): Hono {
    const app = new Hono();

    app.get("/health", (context) => context.json({ status: "ok" }));
    app.route("/", createTopupRoutes(options));

    return app;
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type AppOptions = TopupOptions;
