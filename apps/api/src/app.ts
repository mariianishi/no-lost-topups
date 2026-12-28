import { Hono } from "hono";
import { healthRoutes } from "./health/index.js";
import { topupRoutes, type TopupOptions } from "./topups/index.js";
import { webhookRoutes, type WebhookOptions } from "./webhooks/index.js";

export function createApp(options: AppOptions): Hono {
    const app = new Hono();

    app.route("/", healthRoutes());
    app.route("/", topupRoutes(options));
    app.route("/", webhookRoutes(options));

    return app;
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type AppOptions = TopupOptions & WebhookOptions;
