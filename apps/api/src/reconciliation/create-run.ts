// POST /reconciliation/runs: makes a run by hand, and answers when it has finished.
import { logger } from "@no-lost-topups/shared/logger";
import { Hono } from "hono";
import { runReconciliation, type ReconciliationOptions } from "./run.js";

const FAILURE_STATUS = {
    reconciliation_in_progress: 409,
    operator_unavailable: 503,
    internal_error: 500,
} as const;

export function createRun(options: ReconciliationOptions): Hono {
    const app = new Hono();

    app.post("/reconciliation/runs", async (context) =>
        runReconciliation(options, "manual").match(
            (run) => context.json(run, 201),
            (error) => {
                // The run logs its own failure, and a refused request makes no run.
                if (error === "reconciliation_in_progress") logger.warn("reconciliation run refused", { error });
                return context.json({ error }, FAILURE_STATUS[error]);
            },
        ),
    );

    return app;
}
