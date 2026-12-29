// The only module that writes ledger rows or the stored balance. The ledger is the source of truth,
// and buyer.balance_cents is a copy of what the entries of the buyer add up to.
import { err, ok, ResultAsync, type Result } from "neverthrow";
import type { Database, Transaction } from "./connection.js";
import { wrapError } from "./errors.js";

async function readCause(tx: Transaction, entry: NewLedgerEntry): Promise<CauseRow | undefined> {
    const [row] =
        entry.kind === "topup"
            ? await tx<CauseRow[]> /* sql */ `
          select buyer_id, amount_cents, status from topup where id = ${entry.topupId}
        `
            : await tx<CauseRow[]> /* sql */ `
          select buyer_id, debit_cents as amount_cents, status from "order"
          where id = ${entry.orderId}
        `;
    return row;
}

/** Says why the entry does not match its top-up or order. */
function checkCause(entry: NewLedgerEntry, row: CauseRow | undefined): Result<void, Error> {
    const [cause, id, status] =
        entry.kind === "topup" ? ["top-up", entry.topupId, "confirmed"] : ["order", entry.orderId, "paid"];
    const refuse = (reason: string) => err(new Error(`Refusing a ledger entry for ${cause} ${id}: ${reason}`));

    if (!row) return refuse(`there is no such ${cause}`);
    if (row.buyer_id !== entry.buyerId) {
        return refuse(`it belongs to buyer ${row.buyer_id}, not to buyer ${entry.buyerId}`);
    }
    if (row.amount_cents !== entry.amountCents) {
        return refuse(`its entry holds ${row.amount_cents} cents, not ${entry.amountCents}`);
    }
    if (row.status !== status) return refuse(`it is ${row.status}, not ${status}`);
    return ok();
}

async function insertEntry(tx: Transaction, entry: NewLedgerEntry): Promise<void> {
    const row = {
        buyer_id: entry.buyerId,
        kind: entry.kind,
        amount_cents: entry.amountCents,
        topup_id: entry.kind === "topup" ? entry.topupId : null,
        order_id: entry.kind === "order_payment" ? entry.orderId : null,
        source: entry.kind === "topup" ? entry.source : null,
        reconciliation_run_id:
            entry.kind === "topup" && entry.source === "reconciliation" ? entry.reconciliationRunId : null,
    };
    await tx /* sql */ `insert into ledger_entry ${tx(row)}`;
}

/**
 * Adds the amount of the entry to the stored balance. It locks the row of the buyer until the
 * transaction ends, and adds to what the last commit left there, not to a value read before.
 */
async function addToBalance(tx: Transaction, { buyerId, amountCents }: NewLedgerEntry): Promise<void> {
    await tx /* sql */ `update buyer set balance_cents = balance_cents + ${amountCents} where id = ${buyerId}`;
}

/**
 * Adds one entry to the ledger and its amount to the stored balance, in the transaction of the
 * caller, after the caller has set the top-up to confirmed or inserted the order as paid in it.
 *
 * The caller must roll the transaction back on an error. A refused check leaves the transaction
 * usable, so a commit would keep the status without its entry. A second entry for one top-up or
 * order is an error of the database, from its unique constraint.
 */
export function appendLedgerEntry(tx: Transaction, entry: NewLedgerEntry): ResultAsync<void, Error> {
    const failed = wrapError("Cannot append the ledger entry");
    return (
        ResultAsync.fromPromise(readCause(tx, entry), failed)
            .andThen((row) => checkCause(entry, row))
            .andThen(() => ResultAsync.fromPromise(insertEntry(tx, entry), failed))
            // After the insert, so the row of the buyer is not locked while the entry is written.
            .andThen(() => ResultAsync.fromPromise(addToBalance(tx, entry), failed))
    );
}

/**
 * The balance of a buyer in cents, and 0 for an unknown buyer. With a transaction it reads inside
 * it, so it sees what the transaction has written and not committed.
 */
export function getBalance(sql: Database | Transaction, buyerId: number): ResultAsync<number, Error> {
    const read = async () => {
        // The column is a bigint, which the driver returns as text.
        const [row] = await sql<{ balance_cents: string }[]> /* sql */ `
      select balance_cents from buyer where id = ${buyerId}
    `;
        return Number(row?.balance_cents ?? 0);
    };
    return ResultAsync.fromPromise(read(), wrapError("Cannot read the balance"));
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// Types
////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

/** What changed the balance. A recovered top-up also names the run that found it. */
export type LedgerCause =
    | { kind: "topup"; topupId: string; source: "webhook" }
    | { kind: "topup"; topupId: string; source: "reconciliation"; reconciliationRunId: string }
    | { kind: "order_payment"; orderId: string };

export type NewLedgerEntry = LedgerCause & {
    buyerId: number;
    /** Signed: positive for a top-up, negative for the payment of an order. */
    amountCents: number;
};

/** The top-up or order of an entry, with the amount that its entry must hold. */
interface CauseRow {
    buyer_id: number;
    amount_cents: number;
    status: string;
}
