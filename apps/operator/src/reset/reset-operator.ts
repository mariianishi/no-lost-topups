import { logger } from "@no-lost-topups/shared/logger";
import { Hono } from "hono";
import config from "../config.js";
import type { OperatorState } from "../state.js";

export function resetOperator(state: OperatorState): Hono {
    const app = new Hono();

    app.post("/reset", (context) => {
        state.webhooks.cancel();
        state.scenario = config.defaultScenario;
        logger.info("operator reset", { count: state.payments.reset() });
        return context.body(null, 204);
    });

    return app;
}
