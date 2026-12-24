# Architecture

## System overview
Three parts:
- Web app (Vue): the one-page UI, built to match docs/design/README.md.
- Store API (Hono): top-ups, webhook receiver, reconciliation, order payment, history.
- Mock operator (Hono): separate service with its own state.

Flows:
1. Top-up: UI -> Store API creates a pending top-up -> operator creates a payment -> operator confirms it according to the panel scenario.
2. Webhook path: operator -> POST /webhooks -> signature check -> save the event -> 2xx -> processing step: one transaction (update top-up, credit ledger, mark event processed).
3. Reconciliation path: button or timer (the timer can be switched off) -> Store API -> operator query endpoint -> credits confirmed operations missing from the ledger, marked as recovered.
4. Order payment: UI -> Store API -> one transaction locks the buyer row, checks funds, inserts the order and a debit entry.

## Technologies
- TypeScript, Node.js
- Hono (store API and mock operator)
- Postgres with postgres.js
- Vue 3 with Vite
- ArkType for validation
- Docker Compose to run everything

## Repository structure
    docs/            product.md, architecture.md
    docs/decisions/  one file per category, start at README.md
    docs/design/     UI design reference: screenshot, exported mockup, README
    apps/web/        one-page UI
    apps/api/        store API
    apps/operator/   mock payment operator
    packages/shared/ shared types and schemas
    docker-compose.yml
    package.json     npm workspaces

## Data model
- buyer: id
- catalog_item: id, name, price_cents (seed data)
- topup: id, buyer_id, amount_cents, status (pending, confirmed, failed), status_reason (operator_declined, amount_mismatch, currency_mismatch, not_found, or empty), operator_operation_id (unique, set once the operator creates the payment), created_at
- order: id, buyer_id, catalog_item_id, amount_cents, status (paid, rejected), idempotency_key (unique), created_at
- ledger_entry: id, buyer_id, kind (topup, order_payment), amount_cents (signed), topup_id or order_id, source (webhook, reconciliation), reconciliation_run_id (for reconciliation entries), created_at
- webhook_event: id, operator_operation_id, received_at, payload, processed_at (empty until processed)
- reconciliation_run: id, trigger (manual, periodic), started_at, finished_at, recovered_count

Balance = sum of ledger_entry.amount_cents for the buyer.
Unique constraint: one ledger entry per operator_operation_id.
Rejected orders have no ledger entry.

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
- A repeated idempotency key returns the existing order, and a key reused with a different item is rejected.

## Mock operator interface
- Create payment
- Get or list payments (used by reconciliation)
- Send signed webhook to the store
- Panel controls: scenario for the next top-up (deliver, delay, drop, fail) and delay length

## Testing
- Concurrency: two simultaneous $80 payments on a $100 balance, one paid, one rejected.
- Recovery: dropped webhook, reconcile, late webhook arrives, balance unchanged.
- Isolation: two buyers, balances and history do not mix.
- Signature: webhook with a bad signature is rejected.
- Restart: an event saved but not processed is processed after the restart, and credited once.
- Atomicity: if processing fails midway, neither the status nor the ledger changed.
- Unknown result: an unreadable webhook or an unreachable operator leaves the top-up pending.
- Idempotency: same Pay key sent twice creates one order.

## Load
High load handling is a final optimization phase, see decisions/testing-and-delivery.md.
The guardrails below are cheap habits for the first version, so that phase does not need rewrites.

## Design guardrails for load
1. Short transactions
   - A transaction contains only database statements.
   - No call to the operator or any other service while a lock is held.
   - Payments lock the buyer row, so they run one after another per buyer, and each must finish in milliseconds.
2. Balance behind two functions
   - Every balance read goes through getBalance(buyer), which accepts an optional transaction, so the payment check reads the balance inside the lock.
   - Every ledger insert goes through appendLedgerEntry(...), the only place that writes ledger rows.
   - Today getBalance runs SUM(amount_cents) over the ledger.
   - If summing becomes slow, add buyer.balance_cents.
     appendLedgerEntry updates it in the same transaction as the insert, and getBalance reads it.
     No caller changes.
   - Forbidden: a SUM over ledger_entry anywhere else, and ledger inserts outside appendLedgerEntry.
     Either one would make a stored balance drift or force changes in many places.
   - A test checks that getBalance always equals the sum of the buyer's ledger entries.
3. Indexes in the first schema
   - unique operator_operation_id and idempotency_key
   - ledger_entry (buyer_id)
   - topup (status), so reconciliation finds pending top-ups without scanning the table
   - history ordering (buyer_id, created_at)
4. Paginated history
   - GET /history returns a limited page and a cursor, never all rows.
   - The UI loads more on demand.
5. Bounded reconciliation
   - It checks pending top-ups, plus operator payments created since the last successful run, page by page.
   - The mock operator's list endpoint supports a since filter, a limit, and a cursor from the start.
6. Timeouts
   - Lock timeout and statement timeout are set, so a stuck payment makes others fail fast instead of piling up.
   - The connection pool has an explicit size.
7. Logging with timings
   - Webhook handling, payment, and reconciliation log their duration and counts.
   - The optimization phase starts from these numbers.

Known limit: the periodic job switch lives in memory, so with several API instances it only affects one.
See decisions/operator-and-reconciliation.md for why it is not stored in the database yet.
