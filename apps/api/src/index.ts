import { serve } from "@hono/node-server";
import { logger } from "@no-lost-topups/shared/logger";
import { Result } from "neverthrow";
import { createApp } from "./app.js";
import config, { databaseUrl, operatorUrl, reconciliationIntervalMs, webhookSettings } from "./config.js";
import { openDatabase } from "./db/connection.js";
import { createReconciliationJob } from "./reconciliation/index.js";
import { startEventProcessor } from "./webhooks/processor.js";

// Every setting is read before the database is opened, so a bad one is said at once.
const started = await Result.combine([
    databaseUrl(process.env),
    webhookSettings(process.env),
    reconciliationIntervalMs(process.env),
]).asyncAndThen(([url, webhook, intervalMs]) =>
    openDatabase(url).map((database) => ({ database, webhook, intervalMs })),
);

started.match(
    ({ database, webhook, intervalMs }) => {
        const operator = { database, operatorUrl: operatorUrl(process.env) };
        const reconciliationJob = createReconciliationJob(operator, intervalMs);
        const app = createApp({ ...operator, webhook, reconciliationJob });
        serve({ fetch: app.fetch, port: config.port }, ({ port }) => {
            logger.info("api listening", { port });
        });
        startEventProcessor({ database, webhook });
        reconciliationJob.setEnabled(true);
        logger.info("reconciliation job started", { interval_ms: intervalMs });
    },
    (error) => {
        logger.error("api not started", { reason: error.message });
        // The pool of a failed start is closed, so the process ends here.
        process.exitCode = 1;
    },
);
