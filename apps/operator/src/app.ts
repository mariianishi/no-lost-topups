import { logger } from "@no-lost-topups/shared/logger";
import { Hono } from "hono";
import { Result } from "neverthrow";
import config, { testControlsSetting, webhookSettings, type WebhookSettings } from "./config.js";
import { createPaymentStore, type Payment } from "./payments.js";
import {
    createPaymentBody,
    listPaymentsQuery,
    scenarioBody,
    validate,
    validateJson,
    type ScenarioSetting,
} from "./schemas.js";
import { createTestControls } from "./test-controls.js";
import { createWebhooks, noWebhooks } from "./webhooks.js";

/** One operator, with payments and a scenario of its own. */
export function createApp({ now = () => new Date(), webhooks: settings, testControls = false }: AppOptions = {}): Hono {
    const app = new Hono();
    const payments = createPaymentStore(now);
    const webhooks = settings ? createWebhooks(settings, now) : noWebhooks;
    let setting: ScenarioSetting = config.defaultScenario;

    /** Sends, delays or drops the webhook of a new payment. It never waits for the receiver. */
    function announce(payment: Payment, { scenario, delay_seconds }: ScenarioSetting): void {
        if (scenario === "drop") {
            logger.info("webhook dropped", { scenario, payment_id: payment.id });
            return;
        }
        webhooks.send(payment, scenario === "delay" ? delay_seconds * 1000 : 0);
    }

    app.get("/health", (context) => context.json({ status: "ok" }));

    app.post("/payments", async (context) => {
        const body = await validateJson(createPaymentBody, context.req.json<unknown>());
        // Read once, so one setting decides the status of the payment and its webhook.
        const chosen = setting;
        const status = chosen.scenario === "fail" ? "failed" : "succeeded";

        return body
            .andThen(({ reference, amount_cents }) => payments.create(reference, amount_cents, status))
            .match(
                ({ payment, created }) => {
                    if (!created) return context.json(payment, 200);
                    logger.info("payment created", { id: payment.id, reference: payment.reference });
                    announce(payment, chosen);
                    return context.json(payment, 201);
                },
                (error) => context.json({ error }, error === "reference_conflict" ? 409 : 400),
            );
    });

    app.get("/payments", (context) =>
        validate(listPaymentsQuery, context.req.query()).match(
            ({ reference, since, limit = config.defaultPageSize, cursor: after = 0 }) =>
                context.json(
                    payments.list({
                        limit,
                        after,
                        ...(reference !== undefined && { reference }),
                        ...(since && { since }),
                    }),
                ),
            (error) => context.json({ error }, 400),
        ),
    );

    app.get("/payments/:id", (context) =>
        payments.get(context.req.param("id")).match(
            (payment) => context.json(payment),
            (error) => context.json({ error }, 404),
        ),
    );

    app.get("/scenario", (context) => context.json(setting));

    app.put("/scenario", async (context) =>
        validateJson(scenarioBody, context.req.json<unknown>()).match(
            (next) => {
                setting = next;
                logger.info("scenario set", { ...setting });
                return context.json(setting);
            },
            (error) => context.json({ error }, 400),
        ),
    );

    app.post("/reset", (context) => {
        webhooks.cancel();
        setting = config.defaultScenario;
        logger.info("operator reset", { count: payments.reset() });
        return context.body(null, 204);
    });

    // The one place that switches the test-only routes on.
    if (testControls) app.route("/test", createTestControls(payments, webhooks));
    else app.all("/test/*", (context) => context.json({ error: "not_found" }, 404));

    return app;
}

/** The operator that index.ts serves, with what the environment sets. */
export function createOperator(env: NodeJS.ProcessEnv, options: Pick<AppOptions, "now"> = {}): Result<Hono, Error> {
    return Result.combine([webhookSettings(env), testControlsSetting(env)]).map(([webhooks, testControls]) =>
        createApp({ ...options, webhooks, testControls }),
    );
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface AppOptions {
    /** The clock that stamps new payments and signs their webhooks. */
    now?: () => Date;
    /** Without these the app sends no webhook. */
    webhooks?: WebhookSettings;
    /** Whether the test-only routes are on. */
    testControls?: boolean;
}
