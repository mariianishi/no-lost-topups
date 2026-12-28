// The test-only controls of the mock operator. No scenario makes a payment that is still processing
// or that does not match its top-up, so the tests of reconciliation make one with these. The app
// decides whether they are on.
import { Hono } from "hono";
import type { OperatorState } from "../state.js";
import { changePayment } from "./change-payment.js";
import { sendWebhook } from "./send-webhook.js";

export { testControlsOff } from "./disabled.js";

export function testControlRoutes(state: OperatorState): Hono {
    const app = new Hono();

    app.route("/", changePayment(state));
    app.route("/", sendWebhook(state));

    return app;
}
