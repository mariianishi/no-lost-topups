import { serve } from "@hono/node-server";
import { logger } from "@no-lost-topups/shared/logger";
import { createApp } from "./app.js";
import config, { databaseUrl, operatorUrl } from "./config.js";
import { openDatabase } from "./db/connection.js";

const database = await databaseUrl(process.env).asyncAndThen(openDatabase);

database.match(
    (sql) => {
        const app = createApp({ database: sql, operatorUrl: operatorUrl(process.env) });
        serve({ fetch: app.fetch, port: config.port }, ({ port }) => {
            logger.info("api listening", { port });
        });
    },
    (error) => {
        logger.error("api not started", { reason: error.message });
        // The pool of a failed start is closed, so the process ends here.
        process.exitCode = 1;
    },
);
