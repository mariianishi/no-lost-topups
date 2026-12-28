// pnpm run db:reset: removes every data row of the database the app uses, seeds it again, and
// makes the mock operator forget its payments. It connects as the owner, because the app can
// delete nothing.
import { logger } from "@no-lost-topups/shared/logger";
import { ok, safeTry } from "neverthrow";
import { operatorUrl } from "../config.js";
import { withNamedDatabase } from "../db/connection.js";
import { wrapError } from "../db/errors.js";
import { resetDatabase } from "../db/reset.js";
import { readDatabaseSettings } from "../db/setup-config.js";
import { resetOperator } from "../operator-reset.js";

const result = await safeTry(async function* () {
    const { ownerUrl, database } = yield* readDatabaseSettings(process.env, "DATABASE_OWNER_URL", "DATABASE_URL");
    yield* withNamedDatabase(ownerUrl, database, resetDatabase);
    // Only now, so a refused or failed database reset leaves the operator's payments alone.
    yield* resetOperator(operatorUrl(process.env)).mapErr(
        wrapError("The database was reset, but the operator was not reset"),
    );
    logger.info("database and operator reset", { database });
    return ok();
});

if (result.isErr()) {
    logger.error("reset failed", result.error);
    process.exitCode = 1;
}
