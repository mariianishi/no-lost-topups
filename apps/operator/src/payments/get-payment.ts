import { Hono } from "hono";
import type { OperatorState } from "../state.js";

export function getPayment({ payments }: OperatorState): Hono {
    const app = new Hono();

    app.get("/payments/:id", (context) =>
        payments.get(context.req.param("id")).match(
            (payment) => context.json(payment),
            (error) => context.json({ error }, 404),
        ),
    );

    return app;
}
