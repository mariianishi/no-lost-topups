import { Hono } from "hono";
import type { OperatorState } from "../state.js";
import { getScenario } from "./get-scenario.js";
import { setScenario } from "./set-scenario.js";

export function scenarioRoutes(state: OperatorState): Hono {
    const app = new Hono();

    app.route("/", getScenario(state));
    app.route("/", setScenario(state));

    return app;
}
