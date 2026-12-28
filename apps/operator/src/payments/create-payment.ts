import { logger } from "@no-lost-topups/shared/logger";
import { Hono } from "hono";
import { createPaymentBody, validateJson, type ScenarioSetting } from "../schemas.js";
import type { OperatorState } from "../state.js";
import type { Webhooks } from "../webhooks.js";
import type { Payment } from "./store.js";

export function createPayment(state: OperatorState): Hono {
    const app = new Hono();

    app.post("/payments", async (context) => {
        const body = await validateJson(createPaymentBody, context.req.json<unknown>());
        // Read once, so one setting decides the status of the payment and its webhook.
        const chosen = state.scenario;
        const status = chosen.scenario === "fail" ? "failed" : "succeeded";

        return body
            .andThen(({ reference, amount_cents }) => state.payments.create(reference, amount_cents, status))
            .match(
                ({ payment, created }) => {
                    if (!created) return context.json(payment, 200);
                    logger.info("payment created", { id: payment.id, reference: payment.reference });
                    announce(state.webhooks, payment, chosen);
                    return context.json(payment, 201);
                },
                (error) => context.json({ error }, error === "reference_conflict" ? 409 : 400),
            );
    });

    return app;
}

/** Sends, delays or drops the webhook of a new payment. It never waits for the receiver. */
function announce(webhooks: Webhooks, payment: Payment, { scenario, delay_seconds }: ScenarioSetting): void {
    if (scenario === "drop") {
        logger.info("webhook dropped", { scenario, payment_id: payment.id });
        return;
    }
    webhooks.send(payment, scenario === "delay" ? delay_seconds * 1000 : 0);
}
