import { Hono } from "hono";
import config from "../config.js";
import { createRun } from "./create-run.js";
import { getSchedule } from "./get-schedule.js";
import { createReconciliationJob, type ReconciliationJob } from "./job.js";
import { listRuns } from "./list-runs.js";
import type { ReconciliationOptions } from "./run.js";
import { setSchedule } from "./set-schedule.js";

export { createReconciliationJob } from "./job.js";

export function reconciliationRoutes(options: ReconciliationRouteOptions): Hono {
    const app = new Hono();
    // Without one of the server, the schedule is of a job that is off.
    const job = options.reconciliationJob ?? createReconciliationJob(options, config.reconciliation.defaultIntervalMs);

    app.route("/", createRun(options));
    app.route("/", listRuns(options));
    app.route("/", getSchedule(job));
    app.route("/", setSchedule(job));

    return app;
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export type ReconciliationRouteOptions = ReconciliationOptions & {
    /** The periodic job that the schedule endpoints read and switch. */
    reconciliationJob?: ReconciliationJob;
};
