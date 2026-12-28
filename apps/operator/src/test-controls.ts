// The test-only controls of the mock operator. No scenario makes a payment that is still processing
// or that does not match its top-up, so the tests of reconciliation make one with these. The app
// decides whether they are on.
import { logger } from "@no-lost-topups/shared/logger";
import { Hono } from "hono";
import type { PaymentStore } from "./payments.js";
import { changePaymentBody, validateJson } from "./schemas.js";
import type { Webhooks } from "./webhooks.js";

export function createTestControls(payments: PaymentStore, webhooks: Webhooks): Hono {
    const app = new Hono();

    // Sends no webhook, so the store learns of the change only when it is told or when it asks.
    app.patch("/payments/:id", async (context) =>
        validateJson(changePaymentBody, context.req.json<unknown>())
            .andThen((changes) => payments.update(context.req.param("id"), changes))
            .match(
                (payment) => {
                    logger.info("payment changed", { payment_id: payment.id });
                    return context.json(payment);
                },
                (error) => context.json({ error }, error === "not_found" ? 404 : 400),
            ),
    );

    // A new event with the payment as it is now, sent at once whatever the scenario is.
    app.post("/payments/:id/webhook", (context) =>
        payments.get(context.req.param("id")).match(
            (payment) => context.json({ event_id: webhooks.send(payment) }, 202),
            (error) => context.json({ error }, 404),
        ),
    );

    return app;
}
