import { Hono } from "hono";
import type { OperatorState } from "../state.js";
import { createPayment } from "./create-payment.js";
import { getPayment } from "./get-payment.js";
import { listPayments } from "./list-payments.js";

export function paymentRoutes(state: OperatorState): Hono {
    const app = new Hono();

    app.route("/", createPayment(state));
    app.route("/", listPayments(state));
    app.route("/", getPayment(state));

    return app;
}
