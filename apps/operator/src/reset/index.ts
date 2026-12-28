import { Hono } from "hono";
import type { OperatorState } from "../state.js";
import { resetOperator } from "./reset-operator.js";

export function resetRoutes(state: OperatorState): Hono {
    const app = new Hono();

    app.route("/", resetOperator(state));

    return app;
}
