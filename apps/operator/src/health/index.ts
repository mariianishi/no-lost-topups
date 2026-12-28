import { Hono } from "hono";
import { getHealth } from "./get-health.js";

export function healthRoutes(): Hono {
    const app = new Hono();

    app.route("/", getHealth());

    return app;
}
