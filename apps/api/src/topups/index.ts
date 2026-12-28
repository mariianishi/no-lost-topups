import { Hono } from "hono";
import { createTopup, type TopupOptions } from "./create-topup.js";

export type { TopupOptions } from "./create-topup.js";

export function topupRoutes(options: TopupOptions): Hono {
    const app = new Hono();

    app.route("/", createTopup(options));

    return app;
}
