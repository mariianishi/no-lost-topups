import { Hono } from "hono";
import type { OperatorState } from "../state.js";

export function getScenario(state: OperatorState): Hono {
    const app = new Hono();

    app.get("/scenario", (context) => context.json(state.scenario));

    return app;
}
