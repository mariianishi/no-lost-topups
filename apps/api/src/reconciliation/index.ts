import { Hono } from "hono";
import { createRun } from "./create-run.js";
import { listRuns } from "./list-runs.js";
import type { ReconciliationOptions } from "./run.js";

export type { ReconciliationOptions } from "./run.js";

export function reconciliationRoutes(options: ReconciliationOptions): Hono {
    const app = new Hono();

    app.route("/", createRun(options));
    app.route("/", listRuns(options));

    return app;
}
