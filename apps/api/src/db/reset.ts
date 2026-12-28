import { ResultAsync } from "neverthrow";
import type { Database } from "./connection.js";
import { wrapError } from "./errors.js";
import { insertSeedRows } from "./seed.js";

/** Removes every data row and puts the seed rows back, in one transaction. */
export function resetDatabase(sql: Database): ResultAsync<void, Error> {
    const reset = sql.begin(async (tx) => {
        // All tables in one statement, so the foreign keys between them do not block it.
        await tx /* sql */ `
      truncate ledger_entry, webhook_event, reconciliation_run, "order", topup, catalog_item, buyer
      restart identity
    `;
        await insertSeedRows(tx);
    });
    return ResultAsync.fromPromise(reset, wrapError("Cannot reset the database")).map(() => undefined);
}
