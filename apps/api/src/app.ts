import { Hono } from "hono";
import { catalogRoutes, type CatalogOptions } from "./catalog/index.js";
import { healthRoutes } from "./health/index.js";
import { historyRoutes, type HistoryOptions } from "./history/index.js";
import { orderRoutes, type OrderOptions } from "./orders/index.js";
import { reconciliationRoutes, type ReconciliationRouteOptions } from "./reconciliation/index.js";
import { topupRoutes, type TopupOptions } from "./topups/index.js";
import { webhookRoutes, type WebhookOptions } from "./webhooks/index.js";

export function createApp(options: AppOptions): Hono {
    const app = new Hono();

    app.route("/", healthRoutes());
    app.route("/", catalogRoutes(options));
    app.route("/", topupRoutes(options));
    app.route("/", webhookRoutes(options));
    app.route("/", orderRoutes(options));
    app.route("/", historyRoutes(options));
    app.route("/", reconciliationRoutes(options));

    return app;
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type AppOptions = CatalogOptions
    & HistoryOptions
    & OrderOptions
    & ReconciliationRouteOptions
    & TopupOptions
    & WebhookOptions;
