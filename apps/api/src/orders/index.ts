import { Hono } from "hono";
import { createOrder, type OrderOptions } from "./create-order.js";

export type { OrderOptions } from "./create-order.js";

export function orderRoutes(options: OrderOptions): Hono {
    const app = new Hono();

    app.route("/", createOrder(options));

    return app;
}
