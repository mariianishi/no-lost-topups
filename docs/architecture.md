# Architecture

## System overview
Three parts:
- Web app (Vue): the one-page UI, built to match docs/design/README.md, which calls the store API at `/api`, and the operator's `/operator/scenario`, through the Vite proxy.
- Store API (Hono): catalog, top-ups, webhook receiver, reconciliation, order payment, history.
- Mock operator (Hono): separate service with its own state.

Flows:
1. Top-up: UI sends an idempotency key -> Store API creates a pending top-up -> operator creates a payment, with our top-up ID as the idempotent reference (a retry returns the same payment) -> operator sends the result according to the panel scenario.
   The requests and answers of `POST /topups` are in [decisions/api.md](decisions/api.md).
2. Webhook path: operator -> POST /webhooks -> signature and timestamp check -> save the event -> 2xx -> processing step: one transaction (update top-up, credit ledger, mark event processed).
   Processing starts right after the save.
   Unprocessed events are also picked up at startup and by a short sweep, claimed with row locks, independent of the reconciliation switch.
   A failed processing step is retried with backoff and stops after 5 attempts, and an unreadable event is not retried, see decisions/data-integrity.md.
3. Reconciliation path: button or periodic job -> shared function -> operator query endpoint -> confirms, upgrades, or flags top-ups per the case table, and marks recovered credits.
   The job runs every 30 seconds by default inside the API process, one run at a time through an advisory lock, and has an on/off switch in the UI.
4. Order payment: UI sends an idempotency key -> Store API -> one transaction: lock the buyer row, find the key, check funds, then insert the order as paid together with a debit entry (a negative ledger entry), or as rejected with no debit entry.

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
- buyer: id, balance_cents (bigint, a copy of the sum of the buyer's ledger entries)
- catalog_item: id, name, price_cents (seed data)
- topup: id, buyer_id, amount_cents, status (pending, confirmed, failed), status_reason (operator_declined, amount_mismatch, currency_mismatch, not_found, or null), operator_operation_id (unique, set once the operator creates the payment), idempotency_key (unique), created_at
- order: id, buyer_id, catalog_item_id, amount_cents, debit_cents (generated and stored, minus amount_cents), status (paid, rejected), idempotency_key (unique), created_at
- ledger_entry: id, buyer_id, kind (topup, order_payment), amount_cents (signed), topup_id or order_id, cause_status (generated and stored: confirmed for a top-up entry, paid for a payment entry), source (webhook, reconciliation), reconciliation_run_id (for reconciliation entries), created_at
- webhook_event: id, event_id (unique), operator_operation_id, received_at, payload, processing_state (pending, processed, invalid, stuck), attempts, last_error, next_attempt_at, processed_at (empty until processed)
- reconciliation_run: id, trigger (manual, periodic), started_at, finished_at, recovered_count

Balance = sum of ledger_entry.amount_cents for the buyer, and buyer.balance_cents keeps a copy of it, which getBalance reads.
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
See "Schema assumptions" in decisions/database.md for what the database leaves to code.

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
- Create payment, idempotent by our top-up ID as the reference: `POST /payments` `{reference, amount_cents}` returns 201, 200 on a repeat, 409 `reference_conflict` for another amount, and 400 `invalid_request`.
- Get or list payments (used by reconciliation): `GET /payments/{id}` returns one or 404 `not_found`, and `GET /payments` returns `{payments, next_cursor}`, oldest first.
  It takes `reference`, `since` (inclusive, a time with its zone), `limit` (1 to 100, default 50) and `cursor`.
- A payment is `{id, reference, amount_cents, currency, status, created_at}`, with `status` `processing`, `succeeded` or `failed`, and the operator keeps it in memory.
- Reset: `POST /reset` removes every payment and waiting webhook and restores the scenario `deliver` with a 5 s delay, and `pnpm run db:reset` calls it.
- Webhook retries: 3 retries after 2, 10, and 30 seconds, with a 5 second timeout, all configurable, and the same event ID on every retry
- Send webhook `{event_id, payment}` to the store, signed with HMAC-SHA256 over timestamp and body using a shared secret, with the send time of each attempt as the timestamp, and the store rejects a timestamp more than 5 minutes old (configurable)
- The signature is the header `Operator-Signature: t=<Unix seconds>,v1=<hex of "<t>.<raw body>">`, and the settings are the `WEBHOOK_*` variables in `.env.example`.
- Panel controls: scenario for new top-ups (deliver, delay, drop, fail), which stays until it is changed, and delay length
- Scenario: `GET` and `PUT /scenario` read and set `{scenario, delay_seconds}`, with a delay of 0 to 3600 s, 5 by default.
- Test controls, on only with `OPERATOR_TEST_CONTROLS=true`: `PATCH /test/payments/{id}` changes status, amount or currency, and `POST /test/payments/{id}/webhook` sends a new event.

## Testing
The tests that the design calls for are listed in [testing.md](testing.md).

## Load
High load handling is a final optimization phase, see decisions/testing-and-delivery.md.
The guardrails below are cheap habits for the first version, so that phase does not need rewrites.

## Design guardrails for load
1. Short transactions
   - A transaction contains only database statements.
   - No call to the operator or any other service while a row or transaction lock is held.
   - Payments lock the buyer row and credits change it, so they run one after another per buyer, and each must finish in milliseconds.
2. Balance behind two functions
   - Every balance read goes through getBalance(sql, buyer), where sql is the pool or the caller's transaction, so the payment check reads the balance inside the lock.
   - Every ledger insert goes through appendLedgerEntry(...), the only place that writes ledger rows.
   - getBalance reads buyer.balance_cents, and the ledger stays the source of truth.
   - appendLedgerEntry adds the amount to it in the same transaction as the insert, after it.
   - A transaction locks a top-up row before the buyer row, never after, so the two cannot deadlock.
   - Only appendLedgerEntry writes the column.
   - Forbidden: a SUM over ledger_entry in the app, and ledger inserts or balance writes outside appendLedgerEntry.
     Either one would make the stored balance drift or force changes in many places.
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
