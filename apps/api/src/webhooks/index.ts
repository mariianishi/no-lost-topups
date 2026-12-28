import { Hono } from "hono";
import type { ProcessingOptions } from "./process-event.js";
import { receiveWebhook } from "./receive-webhook.js";

export type { ProcessingOptions as WebhookOptions } from "./process-event.js";

export function webhookRoutes(options: ProcessingOptions): Hono {
    const app = new Hono();

    app.route("/", receiveWebhook(options));

    return app;
}
