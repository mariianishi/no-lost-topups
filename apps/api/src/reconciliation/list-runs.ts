// GET /reconciliation/runs: a page of the runs, newest first, with what each recovered. With
// ?recovered=true, only the runs that recovered something.
import { logger } from "@no-lost-topups/shared/logger";
import { Hono } from "hono";
import { ok } from "neverthrow";
import config from "../config.js";
import { readRuns, type Run } from "../db/reconciliation.js";
import { readCursor, writeCursor } from "./cursor.js";
import type { ReconciliationOptions } from "./run.js";

/** The first `size` of the runs, and the cursor to the next page if there are more. */
function toPage(runs: Run[], size: number): RunPage {
    const shown = runs.slice(0, size);
    const last = runs.length > size ? shown.at(-1) : undefined;
    return { runs: shown, next_cursor: last ? writeCursor(last.id) : null };
}

export function listRuns({ database }: ReconciliationOptions): Hono {
    const app = new Hono();

    app.get("/reconciliation/runs", async (context) => {
        const startedAt = performance.now();
        const duration = () => Math.round(performance.now() - startedAt);
        const cursor = context.req.query("cursor");
        const before = cursor === undefined ? ok(undefined) : readCursor(cursor);
        // Only "true" filters the list, so another value is refused and not taken as no filter.
        const recovered = context.req.query("recovered");
        if (before.isErr() || (recovered !== undefined && recovered !== "true")) {
            logger.warn("reconciliation list failed", { error: "invalid_request", duration_ms: duration() });
            return context.json({ error: "invalid_request" }, 400);
        }

        const { pageSize } = config.reconciliation;
        // One run more than a page says whether another page follows.
        const query = { before: before.value, recoveredOnly: recovered === "true", limit: pageSize + 1 };
        return readRuns(database, query).match(
            (runs) => {
                const page = toPage(runs, pageSize);
                logger.info("reconciliation runs read", { count: page.runs.length, duration_ms: duration() });
                return context.json(page);
            },
            ({ message }) => {
                logger.error("reconciliation list failed", {
                    error: "internal_error",
                    reason: message,
                    duration_ms: duration(),
                });
                return context.json({ error: "internal_error" }, 500);
            },
        );
    });

    return app;
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

interface RunPage {
    runs: Run[];
    next_cursor: string | null;
}
