import { logger } from "@no-lost-topups/shared/logger";
import { Hono } from "hono";
import { scenarioBody, validateJson } from "../schemas.js";
import type { OperatorState } from "../state.js";

export function setScenario(state: OperatorState): Hono {
    const app = new Hono();

    app.put("/scenario", async (context) =>
        validateJson(scenarioBody, context.req.json<unknown>()).match(
            (next) => {
                state.scenario = next;
                logger.info("scenario set", { ...next });
                return context.json(next);
            },
            (error) => context.json({ error }, 400),
        ),
    );

    return app;
}
