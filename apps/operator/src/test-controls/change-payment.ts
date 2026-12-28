import { logger } from "@no-lost-topups/shared/logger";
import { Hono } from "hono";
import { changePaymentBody, validateJson } from "../schemas.js";
import type { OperatorState } from "../state.js";

export function changePayment({ payments }: OperatorState): Hono {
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

    return app;
}
