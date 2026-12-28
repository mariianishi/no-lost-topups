import { Hono } from "hono";
import { healthRoutes } from "./health/index.js";
import { topupRoutes, type TopupOptions } from "./topups/index.js";

export function createApp(options: AppOptions): Hono {
    const app = new Hono();

    app.route("/", healthRoutes());
    app.route("/", topupRoutes(options));

    return app;
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type AppOptions = TopupOptions;
