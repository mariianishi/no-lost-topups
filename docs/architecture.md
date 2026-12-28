# Architecture

## System overview
Three parts:
- Web app (Vue): the one-page UI, built to match docs/design/README.md.
- Store API (Hono): top-ups, webhook receiver, reconciliation, order payment, history.
- Mock operator (Hono): separate service with its own state.

Flows:
1. Top-up: UI sends an idempotency key -> Store API creates a pending top-up -> operator creates a payment, with our top-up ID as the idempotent reference (a retry returns the same payment) -> operator sends the result according to the panel scenario.
2. Webhook path: operator -> POST /webhooks -> signature and timestamp check -> save the event -> 2xx -> processing step: one transaction (update top-up, credit ledger, mark event processed).
   Processing starts right after the save.
   Unprocessed events are also picked up at startup and by a short sweep, claimed with row locks, independent of the reconciliation switch.
   A failed processing step is retried with backoff and stops after 5 attempts, and an unreadable event is not retried, see decisions/data-integrity.md.
3. Reconciliation path: button or periodic job -> shared function -> operator query endpoint -> confirms, upgrades, or flags top-ups per the case table, and marks recovered credits.
   The job runs every 30 seconds by default inside the API process, one run at a time through an advisory lock, and has an on/off switch in the UI.
4. Order payment: UI sends an idempotency key -> Store API -> one transaction: find the key, lock the buyer row, check funds, then insert the order as paid together with a debit entry (a negative ledger entry), or as rejected with no debit entry.

## Web app behavior
- The Pay attempt (key and item) is saved in localStorage before sending, kept on a network error, dropped on a definitive answer, and re-sent after a reload.
- The Add money attempt (key and amount) is handled the same way.
- While paying, Pay and item selection are disabled, and Add money stays enabled.
- While adding money, Add money shows "Adding..." and is disabled, and Pay is not affected.
- The reconciliation switch is held in the API memory, and the UI reads and sets it.
- History loads page by page.

## Technologies
- TypeScript, Node.js
- Hono (store API and mock operator)
- Postgres with postgres.js
- Vue 3 with Vite
- ArkType for validation
- neverthrow for error handling: functions that can fail return a `Result` instead of throwing
- winston for logging: JSON lines, with secrets and signatures never written
- Docker Compose to run everything

## Repository structure
    docs/            product.md, architecture.md
    docs/decisions/  one file per category, start at README.md
    docs/design/     UI design reference: screenshot, exported mockup, README
    docs/process/    how agents work: task list states, verification
    apps/web/        one-page UI
    apps/api/        store API
    apps/operator/   mock payment operator
    packages/shared/ shared logger, types and schemas
    scripts/         helper scripts, such as check-task-list.sh
    init.sh          installs, starts the stack, waits until it is healthy
    docker-compose.yml
    package.json, pnpm-workspace.yaml   pnpm workspaces

## Data model
- buyer: id
- catalog_item: id, name, price_cents (seed data)
- topup: id, buyer_id, amount_cents, status (pending, confirmed, failed), status_reason (operator_declined, amount_mismatch, currency_mismatch, not_found, or null), operator_operation_id (unique, set once the operator creates the payment), idempotency_key (unique), created_at
- order: id, buyer_id, catalog_item_id, amount_cents, debit_cents (generated and stored, minus amount_cents), status (paid, rejected), idempotency_key (unique), created_at
- ledger_entry: id, buyer_id, kind (topup, order_payment), amount_cents (signed), topup_id or order_id, cause_status (generated and stored: confirmed for a top-up entry, paid for a payment entry), source (webhook, reconciliation), reconciliation_run_id (for reconciliation entries), created_at
- webhook_event: id, event_id (unique), operator_operation_id, received_at, payload, processing_state (pending, processed, invalid, stuck), attempts, last_error, next_attempt_at, processed_at (empty until processed)
- reconciliation_run: id, trigger (manual, periodic), started_at, finished_at, recovered_count

Balance = sum of ledger_entry.amount_cents for the buyer.
Unique constraints: one ledger entry per topup_id and one per order_id, and topup.operator_operation_id is unique.
So a top-up is credited once and an order is debited once.
Rejected orders have no ledger entry.
The ledger holds only money movements.
A rejected order exists only in the order table, and History lists it from there with its status.

Two composite foreign keys hold each entry to its cause:
- `(topup_id, buyer_id, amount_cents, cause_status)` references `topup (id, buyer_id, amount_cents, status)`.
- `(order_id, buyer_id, amount_cents, cause_status)` references `order (id, buyer_id, debit_cents, status)`.

So an entry has the buyer and amount of its top-up or order, only a confirmed top-up or a paid order has one, and the status, amount and buyer of a row with an entry cannot change.
The keys are checked at once, so a transaction first confirms the top-up or inserts the paid order, and then appends the entry.
`getBalance` and `appendLedgerEntry` are in `apps/api/src/db/ledger.ts`.
A caller of `appendLedgerEntry` rolls its transaction back on an error, because a refused check leaves the transaction usable.
See "Schema assumptions" in decisions/stack-and-tooling.md for what the database leaves to code.

## Trust rules
The webhook handler and reconciliation share one function that decides whether operator data is credited.
The store sends its own top-up ID to the operator as a reference, and matches events by it.
Only reconciliation looks payments up at the operator, and it can upgrade a failed top-up to confirmed.
An amount or currency mismatch leaves the top-up pending for manual review, found through status_reason and the log.
See decisions/operator-and-reconciliation.md for the rules and cases.

## Key invariants
- A top-up is credited once, whatever the order of webhook, retry, and reconciliation.
- Balance is never negative.
- Order payment is atomic with the balance check.
- A status change and its ledger entry are written in one transaction, on every path.
- An unknown result is pending, only an explicit operator decline makes a top-up failed, and a confirmed top-up never changes.
- A repeated idempotency key returns the existing order or top-up, and a key reused with a different item or amount is rejected.

## Mock operator interface
- Create payment (amount in USD, idempotent by our top-up ID as the reference)
- Get or list payments (used by reconciliation)
- Webhook retries: 3 retries after 2, 10, and 30 seconds, with a 5 second timeout, all configurable, and the same event ID on every retry
- Send webhook to the store, signed with HMAC-SHA256 over timestamp and body using a shared secret, with the send time of each attempt as the timestamp, and the store rejects a timestamp more than 5 minutes old (configurable)
- Panel controls: scenario for new top-ups (deliver, delay, drop, fail), which stays until it is changed, and delay length

## Testing
- Concurrency: two simultaneous $80 payments on a $100 balance, one paid, one rejected.
- Recovery: dropped webhook, reconcile, late webhook arrives, balance unchanged.
- Headline check (race): a late webhook and a reconciliation run process the same top-up at the same moment, and it is credited once, over many repeated runs with random timing.
- Duplicate webhook race: the same event ID arrives twice at the same moment, and it is stored once and credited once.
- Button versus timer: a manual reconciliation and the periodic job start together, and one run happens with no double recovered count.
- Stale failed webhook race: a failed webhook and a reconciliation that sees succeeded run together, and the top-up ends confirmed and credited once.
- Isolation: two buyers, balances and history do not mix.
- Signature: webhook with a bad signature is rejected.
- Old webhook: a webhook with a timestamp older than the limit gets 401 and is not saved.
- Broken event: an unreadable signed event becomes invalid at once and is not retried, an event that keeps failing becomes stuck after 5 attempts, and other events are still processed.
- Log redaction: a log call that carries a secret, a signature, a password, and a connection string writes none of them.
- Restart: an event saved but not processed is processed after the restart, and credited once.
- Atomicity: if processing fails midway, neither the status nor the ledger changed.
- Unknown result: an unreadable webhook or an unreachable operator leaves the top-up pending.
- Idempotency: same Pay key sent twice creates one order, and the same key with a different item is rejected.
- Add money key: the same key sent twice creates one top-up, and the same key with a different amount is rejected.
- Create payment retry: a retried create call produces one operator payment.
- Webhook retry: a retry that arrives after the first was saved is stored once.
- Upgrade: a failed top-up whose payment the operator later reports as succeeded becomes confirmed through reconciliation, never through a webhook alone.
- Mismatch: a wrong amount or currency leaves the top-up pending with its reason, and it is credited once the operator's data matches.
- Not found: a top-up the operator does not know stays pending with not_found.
- Final state: a contradicting event never changes a confirmed top-up.

## Load
High load handling is a final optimization phase, see decisions/testing-and-delivery.md.
The guardrails below are cheap habits for the first version, so that phase does not need rewrites.

## Design guardrails for load
1. Short transactions
   - A transaction contains only database statements.
   - No call to the operator or any other service while a lock is held.
   - Payments lock the buyer row, so they run one after another per buyer, and each must finish in milliseconds.
2. Balance behind two functions
   - Every balance read goes through getBalance(sql, buyer), where sql is the pool or the caller's transaction, so the payment check reads the balance inside the lock.
   - Every ledger insert goes through appendLedgerEntry(...), the only place that writes ledger rows.
   - Today getBalance runs SUM(amount_cents) over the ledger.
   - If summing becomes slow, add buyer.balance_cents.
     appendLedgerEntry updates it in the same transaction as the insert, and getBalance reads it.
     No caller changes.
   - Forbidden: a SUM over ledger_entry anywhere else, and ledger inserts outside appendLedgerEntry.
     Either one would make a stored balance drift or force changes in many places.
   - A test checks that getBalance always equals the sum of the buyer's ledger entries.
3. Indexes in the first schema
   - unique operator_operation_id, event_id, and the idempotency keys of topup and order
   - webhook_event (processing_state, next_attempt_at), so the sweep finds due events without scanning the table
   - unique ledger_entry topup_id and order_id
   - ledger_entry (buyer_id)
   - topup (status), so reconciliation finds pending top-ups without scanning the table
   - history ordering (buyer_id, created_at)
4. Paginated history
   - GET /history returns a limited page and a cursor, never all rows.
   - The UI loads more on demand.
5. Bounded reconciliation
   - It checks pending top-ups, failed top-ups created in the last 24 hours, and operator payments created since the last successful run, page by page.
   - The mock operator's list endpoint supports a since filter, a limit, and a cursor from the start.
6. Timeouts
   - Lock timeout and statement timeout are set, so a stuck payment makes others fail fast instead of piling up.
   - The connection pool has an explicit size.
7. Logging with timings
   - Webhook handling, payment, and reconciliation log their duration and counts.
   - Logs are JSON lines from one winston logger, and never contain a secret or a signature, see decisions/stack-and-tooling.md.
   - The optimization phase starts from these numbers.

Known limit: the periodic job switch lives in memory, so with several API instances it only affects one.
See decisions/operator-and-reconciliation.md for why it is not stored in the database yet.
