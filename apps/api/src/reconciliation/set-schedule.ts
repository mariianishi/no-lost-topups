// PUT /reconciliation/schedule: switches the periodic job on or off.
import { logger } from "@no-lost-topups/shared/logger";
import { type } from "arktype";
import { Hono } from "hono";
import type { ReconciliationJob } from "./job.js";

const scheduleBody = type({
    // The interval cannot be set here, so a body that names it is refused and not ignored.
    "+": "reject",
    enabled: "boolean",
});

export function setSchedule(job: ReconciliationJob): Hono {
    const app = new Hono();

    app.put("/reconciliation/schedule", async (context) => {
        // A body that is not JSON is refused like a wrong one.
        const body = scheduleBody(await context.req.json<unknown>().catch(() => undefined));
        if (body instanceof type.errors) return context.json({ error: "invalid_request" }, 400);

        job.setEnabled(body.enabled);
        const schedule = job.schedule();
        logger.info("reconciliation schedule set", { ...schedule });
        return context.json(schedule);
    });

    return app;
}
