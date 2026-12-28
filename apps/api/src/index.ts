import { serve } from "@hono/node-server";
import { logger } from "@no-lost-topups/shared/logger";
import { Result } from "neverthrow";
import { createApp } from "./app.js";
import config, { databaseUrl, operatorUrl, webhookSettings } from "./config.js";
import { openDatabase } from "./db/connection.js";
import { startEventProcessor } from "./webhooks/processor.js";

// Every setting is read before the database is opened, so a bad one is said at once.
const started = await Result.combine([databaseUrl(process.env), webhookSettings(process.env)]).asyncAndThen(
    ([url, webhook]) => openDatabase(url).map((database) => ({ database, webhook })),
);

started.match(
    ({ database, webhook }) => {
        const app = createApp({ database, webhook, operatorUrl: operatorUrl(process.env) });
        serve({ fetch: app.fetch, port: config.port }, ({ port }) => {
            logger.info("api listening", { port });
        });
        startEventProcessor({ database, webhook });
    },
    (error) => {
        logger.error("api not started", { reason: error.message });
        // The pool of a failed start is closed, so the process ends here.
        process.exitCode = 1;
    },
);
