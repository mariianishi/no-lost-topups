// pnpm run db:setup: creates the roles and the demo and test databases, then migrates, seeds and
// grants access to both. It keeps the existing rows.
import { logger } from "@no-lost-topups/shared/logger";
import { ok, safeTry } from "neverthrow";
import { withNamedDatabase } from "../db/connection.js";
import { readSetupConfig } from "../db/setup-config.js";
import { prepareDatabase, setupRolesAndDatabases } from "../db/setup.js";

const result = await safeTry(async function* () {
    const { superuserUrl, demo, test, passwords } = yield* readSetupConfig(process.env);
    const targets = [demo, test];
    yield* setupRolesAndDatabases(
        superuserUrl,
        passwords,
        targets.map((target) => target.database),
    );

    // By URL, so a database that both point to is prepared once.
    const owners = new Map(targets.map((target) => [target.ownerUrl, target.database]));
    for (const [ownerUrl, database] of owners) {
        const migrations = yield* withNamedDatabase(ownerUrl, database, prepareDatabase);
        logger.info("database ready", { database, migrations });
    }
    return ok();
});

if (result.isErr()) {
    logger.error("database setup failed", result.error);
    process.exitCode = 1;
}
