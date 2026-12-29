# Data integrity and concurrency decisions

## 2026-12-23 Ledger as source of truth
Decision: balance is the sum of append-only ledger entries, each referencing its cause.
Why: history must explain what changed the balance.
Rejected: a single mutable balance column, which cannot explain changes.

## Updated 2026-12-24: Idempotency by operator operation ID, and one ledger entry per cause
Decision: a unique constraint on the operator operation ID, shared by the webhook and reconciliation paths.
In the ledger, topup_id is unique and order_id is unique, so a top-up is credited at most once and an order debited at most once.
Why: a late or duplicate webhook after recovery must not credit twice, and the database enforces it even if application code has a bug.
Both ledger columns are empty on the other kind of row, which a unique constraint allows.
Rejected: application-level checks only, which race.

## Updated 2026-12-25: Webhook is saved first, processed after
Decision: the webhook handler verifies the signature, saves the raw event in webhook_event, commits, and answers 2xx.
Processing (updating the top-up and crediting the ledger) happens afterwards, as a separate step.
Why: saving one row is fast, so the operator gets its answer quickly and does not time out or retry while we do the heavier work.
A saved event cannot be lost by a restart, it stays unprocessed until it is processed.
Notes:
- Processing starts right after the save, in the same process, without making the operator wait.
- Unprocessed events are also picked up at startup and by a short sweep that does not depend on the reconciliation switch.
- Events are claimed with row locks, so two API instances never process the same event.
- A webhook that was never received is recovered by reconciliation.
- Each webhook has an event ID, the same on every retry, and webhook_event.event_id is unique, so a retry that arrives after the first was saved is ignored at the save step.
- Processing has its own retry policy, separate from the operator's delivery retries.
  An event has a processing_state: pending, processed, invalid, or stuck.
- A permanent failure is not retried.
  This is a signed payload that does not match the schema, or has an unknown status.
  The event becomes invalid at once, an error is logged with the event ID and the reason, and the top-up stays pending.
- A transient failure is retried with backoff.
  This is a database error or a lock timeout.
  The event stores attempts, last_error, and next_attempt_at, the delays are 1, 5, 30, 120, and 600 seconds, and after 5 failed attempts the event becomes stuck and an error is logged.
  The attempts and delays are configurable.
- The sweep claims only pending events whose next_attempt_at has passed, so a broken event cannot be retried forever and cannot block the others.
- Invalid and stuck events are not picked up again.
  Reconciliation still recovers the top-up from the operator's data, so no money is lost.
  A stuck event is put back in the queue by a fix (a migration), and never by editing the row by hand.

Rejected: processing inside the request before answering (slower answers, and operator retries under load), answering 2xx before saving (a restart would lose the webhook), unlimited retries (a broken event would loop forever and cost a database call on every sweep), dropping an event after one failure (a short database outage would lose the fast path).

## Updated 2026-12-24: Status change and ledger entry in one transaction
Decision: whenever a top-up changes status, the status update and its ledger entry are written in one Postgres transaction.
This holds on every path: webhook processing, reconciliation, and the failed to confirmed upgrade.
The processed mark on the webhook event is part of the same transaction.
Why: if the server restarts midway, either everything is saved or nothing is, so there is never a confirmed top-up without a credit, or a credit without a confirmed top-up.
Rejected: separate writes without a transaction.

## 2026-12-23 Concurrent payments protected in the database
Decision: order payment runs in one transaction that locks the buyer row, checks funds, then debits.
Why: exactly one of two simultaneous $80 payments on $100 must succeed.
Rejected: read then write (races), in-process mutex (breaks with several processes).

## Updated 2026-12-24: Double-click protection on Pay and Add money
Decision: the UI creates one idempotency key per attempt and reuses it until the server answers.
The API returns the existing order for a repeated key, and rejects a key reused with a different item.
Notes:
- The attempt (key and item) is saved in localStorage before sending, so a reload or crash does not lose it.
- A network error or timeout keeps the key.
  A definitive answer (paid, rejected, validation error) discards it, so buying the same item again works.
- After a reload, an unfinished attempt is re-sent with the same key.
- Choosing another item starts a new key.
- While a request is in progress, Pay shows "Paying..." and Pay and item selection are disabled.
  They are enabled again after an error.
- Add money works the same way: one key per top-up attempt, saved in localStorage, a repeated key returns the existing top-up, and a key reused with a different amount is rejected.
- While its request is in flight, Add money shows "Adding..." and is disabled, and Pay is not affected.

Why: every attempt creates an order or a top-up, so a double-click or a retry after a timeout would create two.
For a top-up, the request may have created it while the answer was lost, and a retry without the key would create a second one.
Rejected: a new key on every click (two clicks would carry two keys and create two orders), a key per item (it would block deliberate repeat purchases), no protection.

## 2026-12-23 Integer cents, USD only
Decision: all amounts are integer cents in USD.
Why: avoids floating point errors, and one currency is enough.
Rejected: floats, multi-currency.

## Updated 2026-12-29: Agents read the database and never change it
Decision: agents have read-only access to the database, and fix wrong data only through a fix.
- Agents query the development database with a read-only role, `agent_readonly`, which has SELECT only.
- Agents never run INSERT, UPDATE, DELETE, TRUNCATE, DROP, or ALTER against it, even to repair data.
- Wrong data is fixed by a `bug` task: a code change or a migration, tested and verified in the loop.
- Tests write only to the one fixed test database, whose name ends with `_test`, see testing-and-delivery.md.
- Resetting the demo data uses the documented reset command, and asks first.
  The one exception: the evaluator may run it on the demo database `store` without asking each time, because an evaluation ends with it.

Why: a hand edit skips the ledger rules (append-only, one credit per top-up, one debit per order), leaves no trace, and hides the bug that produced the bad data.
A fix in code or a migration is reviewed, tested, and repeatable.
The read-only role enforces the rule in the database, so it does not depend on an agent following it.
Rejected: letting agents patch data by hand in development (breaks the invariants and hides the cause), a rule with no database role behind it (it relies on an agent never making a mistake).

## Updated 2026-12-29: A stored balance beside the ledger
Decision: each buyer has a `balance_cents` column, and `appendLedgerEntry` updates it in the same transaction as the ledger entry.
The ledger stays the source of truth, and the column is a copy of its sum.
This changes the option rejected on 2026-12-23: the column does not replace the ledger.
The migration fills the column for the rows that exist.
There is no database rule against a negative balance, no trigger, and no job that repairs a difference.
Why: each order added up the whole ledger under the buyer lock, and 50 orders at once missed the payment target of the load check.
Rejected: a trigger, because `appendLedgerEntry` is already the only writer of ledger rows.

## 2026-12-29 A credit waits for the lock of a payment
Decision: a credit updates the buyer row, so it waits for the payments of that buyer, and a payment waits for it.
Under a very long queue of payments a credit can fail on the lock timeout.
A webhook event stays saved and is retried up to its limit of attempts, and a reconciliation run fails with `internal_error`.
A transaction locks a top-up row before the buyer row, never after, so the two cannot deadlock.
Why: the stored balance has to change in the same transaction as its entry.
