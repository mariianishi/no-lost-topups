import { Hono } from "hono";
import { Result } from "neverthrow";
import config, { testControlsSetting, webhookSettings, type WebhookSettings } from "./config.js";
import { healthRoutes } from "./health/index.js";
import { paymentRoutes } from "./payments/index.js";
import { createPaymentStore } from "./payments/store.js";
import { resetRoutes } from "./reset/index.js";
import { scenarioRoutes } from "./scenario/index.js";
import type { OperatorState } from "./state.js";
import { testControlRoutes, testControlsOff } from "./test-controls/index.js";
import { createWebhooks, noWebhooks } from "./webhooks.js";

/** One operator, with payments and a scenario of its own. */
export function createApp({ now = () => new Date(), webhooks: settings, testControls = false }: AppOptions = {}): Hono {
    const app = new Hono();
    const state: OperatorState = {
        payments: createPaymentStore(now),
        webhooks: settings ? createWebhooks(settings, now) : noWebhooks,
        scenario: config.defaultScenario,
    };

    app.route("/", healthRoutes());
    app.route("/", paymentRoutes(state));
    app.route("/", scenarioRoutes(state));
    app.route("/", resetRoutes(state));
    // The one place that switches the test-only routes on.
    app.route("/test", testControls ? testControlRoutes(state) : testControlsOff());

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
