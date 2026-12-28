// GET /reconciliation/schedule: whether the periodic job is on, and its interval.
import { Hono } from "hono";
import type { ReconciliationJob } from "./job.js";

export function getSchedule(job: ReconciliationJob): Hono {
    const app = new Hono();

    app.get("/reconciliation/schedule", (context) => context.json(job.schedule()));

    return app;
}
