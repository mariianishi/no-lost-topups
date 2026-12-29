# Run and verify

Part of [AGENTS.md](../../AGENTS.md), which imports this file.

[README.md](../../README.md) holds the commands to start, reset, test, run the load check, look into a failure and stop, with the addresses to open and the environment variables.
This file holds only what the README does not say, and its commands are run from the repository root too.

There is a stack to run: Postgres, the store API, the mock operator and the web app, in Docker Compose.
The API answers a health check, `GET /catalog`, `POST /topups`, `POST /webhooks`, `POST /orders`, `GET /history`, `POST` and `GET /reconciliation/runs` and `GET` and `PUT /reconciliation/schedule`, the web page has Add money, Shop, History, Reconciliation and Mock operator, and the mock operator creates and lists payments and sends their webhooks.
The Node and pnpm versions are pinned in the root `package.json`.

Install and data:
- `pnpm install` installs after a dependency change.
- `docker compose down -v` stops the stack and deletes the data, so ask first.

Addresses, on 127.0.0.1 only:
- the web app forwards `/api` to the API at `API_URL`, and `/operator/scenario`, the one operator path, to `OPERATOR_URL`
- `curl -i http://localhost:5173/operator/scenario` answers the operator's scenario through the web app
- mock operator `http://localhost:3001/health`
- Postgres `127.0.0.1:5434`, with the demo database `store` and the test database `store_test`

Database roles, set up by `./init.sh`, with their URLs in `.env.example`:
- `store_app`: what the app connects as. It reads, inserts and updates, never deletes, and cannot update `ledger_entry`.
- `store_owner`: migrates, seeds, grants and resets. The grants are in `apps/api/src/db/grants.ts`.
- `postgres`: the superuser, used only to create the roles and databases.
- `agent_readonly`: reads only, and is what agents query with.

Static checks:
- `pnpm run build`
- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm run format:check`
- `./scripts/check-task-list.sh`

`pnpm run typecheck` and `pnpm run lint` need no build, because they read the shared package from its sources.

Parts of the test suite:
- `pnpm exec vitest run --project unit` runs the unit tests without Postgres.
- `pnpm exec vitest run packages/shared/src/__tests__/logger.test.ts` runs a single test file.

End-to-end check, see README section 4:
- The browser download is needed once per machine and again after a Playwright version change.
  It is a network call to a host that is not `localhost`, so ask first.
- The check starts no server of its own, and fails before the first test when the stack is down.
- It runs the tests in `e2e/` in Chromium at 1366 x 768, one at a time.
- It removes the mock operator's payments, resets its scenario, reads the logs of the stack, and waits for webhook delays, retries and periodic runs.
- It stops and starts the `api` service, and if the run is killed meanwhile, `./init.sh` starts it again.
- It signs webhooks with the placeholder secret of `.env.example`, so the stack must use that one.
- It leaves top-ups, orders, ledger entries, webhook events and reconciliation runs in the demo database `store`, and it spends the demo balance.
- Its reconciliation run also marks older `pending` top-ups that the operator does not know as `not_found`.
- It switches the periodic reconciliation off while it runs, and on again after, so a killed run leaves it off until `./init.sh`.
- A failed run leaves its details in `test-results/`, which git ignores.

Load check, see README section 4:
- Ask before the reset in front of it.
  Without a reset the check stops before it writes anything.
- History reads of an open web page add noise to the measurements.
- It creates its data in `store` through the API and the mock operator, and signs webhooks with the placeholder secret of `.env.example`.
- It prints MET or MISSED for each target.
  A double credit, a negative balance, or a scenario that could not be measured makes it exit non-zero.
- It switches the periodic reconciliation off and on again after, and leaves the scenario `deliver`, so after a killed run, run `./init.sh`.

Web page, by an agent:
- `chrome-devtools-axi open http://localhost:5173/`, then `snapshot` and `screenshot <absolute path>`.
- `chrome-devtools-axi emulate --viewport 390x844x1` gives the phone width, which `resize` does not.

Store API, by hand:
- `curl http://localhost:3000/catalog` lists the three items and their prices, and `curl http://localhost:5173/api/catalog` answers the same through the web app.
- `curl -H 'content-type: application/json' -d '{"amount_cents":5000,"idempotency_key":"demo-key-1"}' http://localhost:3000/topups` creates a pending top-up with its operator payment, and writes to `store`.
  The same command again returns that top-up with status 200.
- `POST /webhooks` takes only events signed with `WEBHOOK_SECRET`.
  The operator sends one for each new payment, and the top-up turns `confirmed` within a second under `deliver`.
  The API log shows `webhook received` and `webhook processed`.
- `curl -H 'content-type: application/json' -d '{"catalog_item_id":"phone-case","idempotency_key":"demo-order-1"}' http://localhost:3000/orders` pays $30 from the balance, or saves a `rejected` order when the balance is lower, and writes to `store`.
  It answers 201, and the same command again returns that order with status 200.
  The other items are `headphones` and `keyboard`.
- `curl -i http://localhost:3000/history` answers the balance and the 20 newest top-ups and orders.
  `curl "http://localhost:3000/history?cursor=<next_cursor>"` answers the next page.
- `curl -X POST http://localhost:3000/reconciliation/runs` makes a reconciliation run and answers 201 with what it recovered, and writes to `store`.
  `curl "http://localhost:3000/reconciliation/runs?recovered=true"` lists only the runs that recovered something.
- The stack makes a run by itself every 30 s, or every `RECONCILIATION_INTERVAL_MS`, which also writes to `store`.
  `curl http://localhost:3000/reconciliation/schedule` shows the switch, and `curl -X PUT -H 'content-type: application/json' -d '{"enabled":false}' http://localhost:3000/reconciliation/schedule` turns it off until the API restarts.

Mock operator, by hand:
- `curl -X POST -H 'content-type: application/json' -d '{"reference":"demo-topup-1","amount_cents":5000}' http://localhost:3001/payments` creates a payment.
- `curl "http://localhost:3001/payments?reference=demo-topup-1"` lists it.
- `curl -X PUT -H 'content-type: application/json' -d '{"scenario":"drop"}' http://localhost:3001/scenario` sets what happens to new payments: `deliver`, `delay`, `drop` or `fail`.
  `curl http://localhost:3001/scenario` shows it.
- `curl -X PATCH -H 'content-type: application/json' -d '{"status":"processing","amount_cents":6000,"currency":"EUR"}' http://localhost:3001/test/payments/<id>` changes a payment, with the test controls on.
- `curl -X POST http://localhost:3001/test/payments/<id>/webhook` sends its webhook again.
- `curl -X POST http://localhost:3001/reset` removes every payment, cancels waiting webhooks and restores `deliver` with a 5 s delay.

Data and logs:
- Ask before resetting the demo data.
  Only the evaluator has a standing approval for it, on the demo database.
  The reset needs the stack running: if the operator cannot be reached, it fails after the database was reset.
- `./scripts/db-query.sh store "select name, price_cents from catalog_item"` queries the database as `agent_readonly`, and `store_test` is the other database.
  Agents query with this script, see "Postgres queries, every agent" in `permissions.md` for what enforces it and what does not.
- `docker compose logs` shows the logs of every service.
  The API and the operator log through the shared logger in `packages/shared`, as JSON lines, and the web app prints the plain text of Vite.

Settings:
- An existing `.env` keeps its values, so copy new or changed ones from `.env.example` yourself.
- `DATABASE_SERVER` stays empty on the host.
- A database URL takes no `?` parameters, and all of them must write the same host and port, or `./init.sh` fails.
- A `.env` or a database volume from before the `store_app` role does not work: run `cp .env.example .env`, which only the user can, and `docker compose down -v`.
- The upgrade steps of README section 8 are what a `store` database with ledger entries and no `buyer.balance_cents` column needs, so that no old API writes an entry while the migration runs.

Keep `init.sh` and `.claude/settings.json` in line with what is written here and in the README.
Update the README or this file in the same change whenever one of these commands changes.
