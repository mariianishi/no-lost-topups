import { Hono } from "hono";
import type { OperatorState } from "../state.js";

export function sendWebhook({ payments, webhooks }: OperatorState): Hono {
    const app = new Hono();

    // A new event with the payment as it is now, sent at once whatever the scenario is.
    app.post("/payments/:id/webhook", (context) =>
        payments.get(context.req.param("id")).match(
            (payment) => context.json({ event_id: webhooks.send(payment) }, 202),
            (error) => context.json({ error }, 404),
        ),
    );

    return app;
}
