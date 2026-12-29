# No Lost Top-ups

A demo store: a buyer tops up a balance and pays for orders from it.
A mock payment operator reports top-ups by signed webhooks, and reconciliation asks the operator for what was missed.

## 1. Start
You need Node 26, pnpm 11.1.0, Docker with Compose v2, and the ports 3000, 3001, 5173 and 5434 free.
Run every command from the repository root.
```sh
./init.sh
```
It creates `.env` from `.env.example` if it is missing, installs dependencies, sets up the databases and starts the stack with the mock operator.
It ends with `==> Ready`, after a table that shows `postgres`, `api`, `operator` and `web` as healthy.
Git ignores `.env`, and `./init.sh` never overwrites it.

| Variable | Default in `.env.example` | Meaning |
| --- | --- | --- |
| `POSTGRES_PASSWORD` | `local-only-superuser-password` | Password of the Postgres superuser |
| `DATABASE_SUPERUSER_URL` | `postgres://postgres:local-only-superuser-password@127.0.0.1:5434/postgres` | Creates roles and databases |
| `DATABASE_URL` | `postgres://store_app:local-only-app-password@127.0.0.1:5434/store` | The app's demo database |
| `DATABASE_OWNER_URL` | `postgres://store_owner:local-only-owner-password@127.0.0.1:5434/store` | Migrates, seeds and resets it |
| `DATABASE_SERVER` | empty | Host and port that replace those of `DATABASE_URL`, set by Compose |
| `TEST_DATABASE_URL` | `postgres://store_app:local-only-app-password@127.0.0.1:5434/store_test` | The app in tests |
| `TEST_DATABASE_OWNER_URL` | `postgres://store_owner:local-only-owner-password@127.0.0.1:5434/store_test` | Prepares the test database |
| `AGENT_READONLY_PASSWORD` | `local-only-readonly-password` | Password of the read-only role |
| `OPERATOR_URL` | `http://127.0.0.1:3001` | Where the mock operator is |
| `API_URL` | `http://127.0.0.1:3000` | Where the web server forwards `/api` |
| `WEBHOOK_URL` | `http://api:3000/webhooks` | Where the operator sends webhooks |
| `WEBHOOK_SECRET` | `local-only-webhook-secret` | Signs and checks webhooks |
| `WEBHOOK_TIMEOUT_MS` | `5000` | How long the operator waits for an answer |
| `WEBHOOK_RETRY_DELAYS_MS` | `2000,10000,30000` | Waits before the operator's delivery retries |
| `WEBHOOK_TOLERANCE_SECONDS` | `300` | How far a signing time may be from the store's clock |
| `WEBHOOK_PROCESS_MAX_ATTEMPTS` | `5` | Attempts to process a saved event before it is `stuck` |
| `WEBHOOK_PROCESS_RETRY_DELAYS_MS` | `1000,5000,30000,120000,600000` | Waits between those attempts |
| `WEBHOOK_SWEEP_INTERVAL_MS` | `1000` | How often the store looks for events that are due |
| `RECONCILIATION_INTERVAL_MS` | `30000` | Wait between two periodic reconciliation runs |
| `OPERATOR_TEST_CONTROLS` | `true` | Test-only controls of the mock operator |

## 2. Test data and reset
One buyer with $0.00, and three items: Headphones $80, Keyboard $80 and Phone case $30.
`pnpm run db:reset` empties the demo database `store` and the operator's payments, and ends with `database and operator reset`.

## 3. Main scenario
Start right after a reset and open <http://localhost:5173/>: the balance reads $0.00, and History has no operations.
1. Under Reconciliation, switch `Run every 30 seconds` to Off.
2. Under Mock operator, choose `Webhook delayed`, type 60 into `Delay, seconds (delayed only)` and press Enter.
3. Type 100.00 into `Amount, USD` and press `Add money`: the top-up is `pending`, and the balance is $0.00.
4. Within a minute, press `Run reconciliation`: the list shows `Run at HH:MM, 1 recovered: Top-up $100.00`.
   History shows the top-up as `confirmed` and `Recovered`, and the balance is $100.00.
5. Select Headphones and press `Pay`: the order is `paid`, and the balance is $20.00.
6. Select Keyboard and press `Pay`: the page says `Insufficient funds. Nothing was debited.`, and the balance stays $20.00.
7. A minute after step 3 the late webhook arrives, and the balance is still $20.00.
   After that minute, `docker compose logs api | grep "webhook not credited"` prints a line with `"reason":"topup_confirmed"`.
8. Choose `Webhook delivered`, type 50.00 and press `Add money`: with no run the top-up is `confirmed`, the balance is $70.00, and its row has no `Recovered` tag.
9. Switch `Run every 30 seconds` back to On.

## 4. Tests
Run these in order, with the stack up.
```sh
pnpm test
pnpm test headline-race
pnpm test orders.db -t "two orders at once" --reporter=verbose
pnpm exec playwright install chromium
pnpm run test:e2e
pnpm run db:reset
pnpm exec playwright test --config playwright.load.config.ts
pnpm run db:reset
```
- All tests: 915 pass, with none failed or skipped, and they write only to the database `store_test`.
- Headline check: it prints `headline race: 100 runs, 0 double credits`.
  It catches a late webhook and a reconciliation run that both credit one top-up, 100 times over with a fresh top-up.
  A broken safeguard shows as a failed test, not as a count above 0, because the database itself refuses a second credit.
- Concurrency check, one test alone: `two orders at once on a balance for one give one paid and one rejected` passes.
  Two $80 orders arrive at the same time on a balance of $100.
- End-to-end tests: they drive the running stack in Chromium, downloaded once per machine, and end with `45 passed`.
  They take about 4 minutes and leave their data in `store`.
- Load check: it takes about 3 minutes, needs the reset before it and no open web page, and ends with `load: <met> of 14 targets met`.
  A missed speed target still exits 0, but a double credit or a negative balance does not.

## 5. Key decisions, checks and limitations
- The append-only ledger is the source of truth, and `buyer.balance_cents` is a copy of its sum, written in the same transaction.
- The database allows one ledger entry per top-up and one per order: one credit and one debit.
- A payment locks the buyer row, checks the funds and debits in one transaction.
- A webhook is checked, saved and answered first, and processed after, and its signature is valid for 5 minutes.
- The operator retries a delivery after 2, 10 and 30 seconds, and the store separately retries the processing of a saved event, then marks it `stuck`.
- Webhooks and reconciliation use one function to decide on a credit, and an unknown result stays `pending`, never `failed`.
- One key per Pay or Add money attempt stops a repeated request from creating a second order or top-up.
- Checks: concurrency, the headline and three other races, recovery, restart, idempotency, signatures and two buyers, see [testing](docs/testing.md).

## 6. Assumptions
- "Buyer selects an order" implies orders to choose from: three fixed items stand for them, and each payment creates a new order, so the demo repeats without a reset and two $80 items can compete.
- One demo buyer, no login, USD only, amounts in integer cents.
- A mock operator, not Stripe, so that a webhook can be dropped or delayed on demand.
- Delivery retries are short and reconciliation runs every 30 seconds, so that the demo shows recovery.
- A wrong amount or currency, or a payment unknown to the operator, leaves the top-up `pending` with its reason.
- Reconciliation can confirm a `failed` top-up for 24 hours after its creation, and a webhook alone never does.
- Every decision and its reason is in [docs/decisions](docs/decisions/README.md).

## 7. Known limitations
- The reconciliation switch is in memory: it is on again after a restart, and affects one API instance only.
- The operator keeps its payments in memory, and `./init.sh` restarts it, so a top-up still `pending` then stays `pending` with the reason `not_found`.
- A `failed` top-up older than 24 hours is never credited, even if its payment succeeded, and reconciliation logs nothing about it.
- Only code keeps the stored balance equal to the ledger and not below zero, and nothing repairs a difference.
- There is no login or authentication: whatever reaches these local ports can spend the balance.
- There is no review screen for a mismatch, and there are no refunds.

Load, on one laptop: all 14 targets were met in three runs in a row, each from a reset database, with 100,000 top-ups.
One target was changed after a miss, see the numbers in [load results](docs/load-results.md).

## 8. If something fails
```sh
docker compose ps
curl -i http://localhost:3000/health
docker compose logs api | grep -E '"level":"(warn|error)"'
docker compose logs operator
curl http://localhost:3000/reconciliation/runs
curl http://localhost:3001/payments
./scripts/db-query.sh store "select event_id, processing_state, attempts, last_error from webhook_event order by received_at desc limit 10"
./scripts/db-query.sh store "select id, status, status_reason, amount_cents from topup where status <> 'confirmed' order by created_at desc limit 10"
./scripts/db-query.sh store "select balance_cents, (select coalesce(sum(amount_cents), 0) from ledger_entry where buyer_id = buyer.id) as ledger_sum from buyer"
```

| Symptom | Look for | Open, in `apps/api/src/` if not at the root |
| --- | --- | --- |
| `port is already allocated` or `address already in use` | Another process on a port of section 1 | `docker-compose.yml` |
| `Cannot reach the database server` | The stack is down: `./init.sh` | `db/connection.ts` |
| A top-up stays `pending` | `webhook rejected`, `invalid`, `stuck` or `not credited`, the operator log, the Mock operator panel | `webhooks/`, `topup-decision.ts` |
| A run recovers nothing | `reconciliation run failed`, `reconciliation not credited`, a run with no `finished_at` | `reconciliation/run.ts`, `operator-payments.ts` |
| The balance looks wrong | `balance_cents` differs from `ledger_sum` | `db/ledger.ts`, `apply-payment.ts` |
| Pay or Add money fails | `order request failed`, `topup request failed` | `orders/create-order.ts`, `topups/create-topup.ts` |

To upgrade a database that holds data, run `docker compose down`, which keeps the data, then `./init.sh`.

## 9. Handoff to the next engineer
- Reproduce the result with sections 1 to 4, in order.
- Read [product](docs/product.md), then [architecture](docs/architecture.md) with its invariants, before changing anything about money.
- `apps/api` is the store, `apps/operator` the mock operator, `apps/web` the page, and `e2e/` and `load/` check the running stack.
- When the scenario stops working, start with section 8, then `pnpm test`.
- The AI agent sessions of the work are listed in [agent sessions](handoff/agent-sessions.md).
- Stop the stack and keep the data with `docker compose down`.

## 10. What I would do differently
I ran one task at a time, which kept changes easy to review but was slow.
Next time I would plan for parallel agents from the start: agree on API contracts first, split the work by module (API, operator, web), and give each agent its own worktree, database and ports.
I would also keep the agent process lighter, with less time on harness safety rules and repeated evaluation.
I have not tested whether this would have been faster.
