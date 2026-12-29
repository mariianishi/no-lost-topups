// GET /catalog: the items that the store sells, with the prices that it charges.
import { logger } from "@no-lost-topups/shared/logger";
import { Hono } from "hono";
import { readCatalog } from "../db/catalog.js";
import type { Database } from "../db/connection.js";

export function getCatalog({ database }: CatalogOptions): Hono {
    const app = new Hono();

    app.get("/catalog", async (context) => {
        const startedAt = performance.now();
        const duration = () => Math.round(performance.now() - startedAt);

        return readCatalog(database).match(
            (items) => {
                logger.info("catalog read", { count: items.length, duration_ms: duration() });
                return context.json({ items });
            },
            ({ message }) => {
                logger.error("catalog request failed", {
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

export interface CatalogOptions {
    database: Database;
}
