// Under __tests__, because only db/ledger.ts has statements on the ledger outside the tests.
import type { Database } from "../../../db/connection.js";

export function ledgerRows(sql: Database) {
    return sql<LedgerRow[]> /* sql */ `select topup_id, amount_cents, source from ledger_entry order by id`;
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export interface LedgerRow {
    topup_id: string;
    amount_cents: number;
    source: string;
}
