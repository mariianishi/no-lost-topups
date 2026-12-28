import { serve } from "@hono/node-server";
import { logger } from "@no-lost-topups/shared/logger";
import { createOperator } from "./app.js";
import config from "./config.js";

createOperator(process.env).match(
    (app) => {
        serve({ fetch: app.fetch, port: config.port }, ({ port }) => {
            logger.info("operator listening", { port });
        });
    },
    (error) => {
        logger.error("operator not started", { reason: error.message });
        // Nothing else keeps the process running, so it ends here.
        process.exitCode = 1;
    },
);
