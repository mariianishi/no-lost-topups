# Run and verify

Part of [AGENTS.md](../../AGENTS.md), which imports this file.

There is a stack to run: Postgres, the store API, the mock operator and the web app, in Docker Compose.
The API answers a health check, `GET /catalog`, `POST /topups`, `POST /webhooks`, `POST /orders`, `GET /history`, `POST` and `GET /reconciliation/runs` and `GET` and `PUT /reconciliation/schedule`, the web page has Add money, Shop, History, Reconciliation and Mock operator, and the mock operator creates and lists payments and sends their webhooks.
Every command here was run from the repository root.
The Node and pnpm versions are pinned in the root `package.json`.

Install and start:
- `./init.sh` checks the tools, creates `.env` from `.env.example` if it is missing, installs from the lockfile, starts Postgres, sets up both databases, starts the other services and waits until all are healthy.
- `pnpm install` installs after a dependency change.
- `docker compose down` stops the stack and keeps the data.
- `docker compose down -v` also deletes the data, so ask first.

Addresses, on 127.0.0.1 only:
- web app `http://localhost:5173/`, which forwards `/api` to the API at `API_URL`, and `/operator/scenario`, the one operator path, to `OPERATOR_URL`
- `curl -i http://localhost:5173/operator/scenario` answers the operator's scenario through the web app
- API `http://localhost:3000/health`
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

Tests:
- `pnpm test` runs the whole suite, unit and database tests, and needs Postgres from the stack.
- `pnpm exec vitest run --project unit` runs the unit tests without Postgres.
- `pnpm exec vitest run packages/shared/src/__tests__/logger.test.ts` runs a single test file.
- `pnpm test headline-race` runs the headline check alone, 100 races of a late webhook and a reconciliation run on one top-up, and prints `headline race: 100 runs, 0 double credits`.
  It needs Postgres from the stack, and `pnpm test` runs it too.

End-to-end check, in a real browser against the running stack, in this order:
1. `./init.sh` starts the stack.
   The check starts no server of its own, and fails before the first test when the stack is down.
2. `pnpm exec playwright install chromium` downloads the browser, once per machine and again after a Playwright version change.
   It is a network call to a host that is not `localhost`, so ask first.
3. `pnpm run test:e2e` runs the tests in `e2e/` in Chromium at 1366 x 768, one at a time.
   It removes the mock operator's payments, resets its scenario, reads `docker compose logs`, and waits for webhook delays and retries, for over a minute.
   It stops and starts the `api` service, and if the run is killed meanwhile, `./init.sh` starts it again.
   It signs webhooks with the placeholder secret of `.env.example`, so the stack must use that one.
   It leaves top-ups, orders, ledger entries, webhook events and reconciliation runs in the demo database `store`, which `pnpm run db:reset` removes, and it spends the demo balance.
   Its reconciliation run also marks older `pending` top-ups that the operator does not know as `not_found`.
   It switches the periodic reconciliation off while it runs, and on again after, so a killed run leaves it off until `./init.sh`.
   One test waits for periodic runs, for over a minute.
   `pnpm test` does not include them.

A failed run leaves its details in `test-results/`, which git ignores.

Load check, the four load scenarios against the running stack, in this order:
1. `./init.sh` starts the stack.
   Close any page of the web app, because its history reads add noise to the measurements.
2. `pnpm run db:reset` empties the demo database, so ask first.
   Without it the load check stops before it writes anything.
3. `pnpm exec playwright test --config playwright.load.config.ts` takes about 3 minutes.
   It creates over 100,000 top-ups and ledger entries in `store` through the API and the mock operator, and signs webhooks with the placeholder secret of `.env.example`.
   It prints MET or MISSED for each target, and last `load: <met> of 14 targets met`.
   A missed target leaves the exit code 0.
   A double credit, a negative balance, or a scenario that could not be measured makes it non-zero.
   It switches the periodic reconciliation off and on again after, and leaves the scenario `deliver`, so after a killed run, run `./init.sh`.
   `pnpm run db:reset` afterwards restores the demo data.

Web page, by hand:
- Open `http://localhost:5173/`, add money and pay for an item, which writes to `store`.
- An agent drives it with `chrome-devtools-axi open http://localhost:5173/`, `snapshot` and `screenshot <absolute path>`.
  `chrome-devtools-axi emulate --viewport 390x844x1` gives the phone width, which `resize` does not.

Store API, by hand:
- `curl http://localhost:3000/catalog` lists the three items and their prices, and `curl http://localhost:5173/api/catalog` answers the same through the web app.
- `curl -H 'content-type: application/json' -d '{"amount_cents":5000,"idempotency_key":"demo-key-1"}' http://localhost:3000/topups` creates a pending top-up with its operator payment, and writes to `store`.
  The same command again returns that top-up with status 200.
- `POST /webhooks` takes only events signed with `WEBHOOK_SECRET`.
  The operator sends one for each new payment, and the top-up turns `confirmed` within a second under `deliver`.
  `docker compose logs api` shows `webhook received` and `webhook processed`.
- `curl -H 'content-type: application/json' -d '{"catalog_item_id":"phone-case","idempotency_key":"demo-order-1"}' http://localhost:3000/orders` pays $30 from the balance, or saves a `rejected` order when the balance is lower, and writes to `store`.
  It answers 201, and the same command again returns that order with status 200.
  The other items are `headphones` and `keyboard`.
- `curl -i http://localhost:3000/history` answers the balance and the 20 newest top-ups and orders.
  `curl "http://localhost:3000/history?cursor=<next_cursor>"` answers the next page.
- `curl -X POST http://localhost:3000/reconciliation/runs` makes a reconciliation run and answers 201 with what it recovered, and writes to `store`.
  `curl http://localhost:3000/reconciliation/runs` lists the runs, newest first.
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
- `docker compose logs operator` shows each webhook attempt of a new payment.

Data and logs:
- `pnpm run db:reset` restores the seed data of the demo database and resets the mock operator, so ask first.
  Only the evaluator has a standing approval for it, on the demo database.
  It needs the stack running: if the operator cannot be reached, it fails after the database was reset.
- `./scripts/db-query.sh store "select name, price_cents from catalog_item"` queries the database as `agent_readonly`, and `store_test` is the other database.
  Agents query with this script, see "Postgres queries, every agent" in `permissions.md` for what enforces it and what does not.
- `docker compose ps` shows the state of the services, and `docker compose logs` their logs.
  The API and the operator log through the shared logger in `packages/shared`, as JSON lines, and the web app prints the plain text of Vite.

Common failures:
- `port is already allocated` or `address already in use` from `./init.sh`: another process or container holds one of the ports above.
  The last line of the script then only says that a service did not become healthy.
- `Cannot reach the database server` from `pnpm test`: the stack is not running, so run `./init.sh`.

The environment variables are listed in `.env.example`.
`./init.sh` does not overwrite an existing `.env`, so copy new or changed values yourself.
`DATABASE_SERVER` stays empty on the host, and Compose sets it for the `api` service.
A database URL takes no `?` parameters, and all of them must write the same host and port, or `./init.sh` fails.
A `.env` or a database volume from before the `store_app` role does not work: run `cp .env.example .env`, which only the user can, and `docker compose down -v`.
A `store` database that has ledger entries and no `buyer.balance_cents` column gets it with `docker compose down`, which keeps the data, and then `./init.sh`, so that no old API writes an entry while the migration runs.

When the README exists, this section links to it and does not repeat its commands.
Keep `init.sh` and `.claude/settings.json` in line with what is written here.
Update this section in the same change whenever one of these commands changes.
