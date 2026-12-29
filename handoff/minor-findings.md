# Minor Findings

Part of [session-handoff.md](session-handoff.md).

From T03:
- A top-up or order id that is not a UUID gives a wrapped Postgres error from `appendLedgerEntry`, not the "no such" refusal.
  Read in the code, not run.
  T09 should validate the operator's reference first.
- The `catalog_item_id` of a paid order can still change, and "Schema assumptions" does not name it.

From T04:
- "Repository structure" in `docs/architecture.md` does not list `e2e/` or `playwright.config.ts`.
- The debug-code grep of the Session Exit Checklist does not cover `e2e/`, although lint does.

From T27 and T28:
- The `curl * http://localhost:*` allow rule also matches a `curl` that sends data to another `http` host and ends with a localhost address.
  Read in the rule, not run.
- The project guard does not catch `pnpm --filter <package> exec psql`.
  No allow rule pre-approves it any more.
- Both command guards read a command before the shell expands braces.
  In the evaluator's guard this also lets `find . {-delete,}` through, by reading.
- The project guard misses launchers it does not list, such as `stdbuf`, and refuses some reading commands, such as a search for escaped backticks with `psql`.
- No test fails if `openTestDatabase` stops checking the connected database name.
- A comment in `.claude/hooks/check-command.mjs` still says the allow rule fixes `-U agent_readonly`.
- ESLint ignores `.claude/hooks/`.
- `scripts/db-query.sh` has no `Edit` or `Write` ask rule, unlike `check-task-list.sh`.

Other findings from T26's evaluation:
- `agent_readonly` and `store_app` may call `lo_create` and the other large object functions.
- Both may connect to `postgres` and `template1`, and have TEMPORARY in `postgres`.
- Grants run in a later transaction than migrations, and database creation is outside the setup lock.
- `apps/api/dist/db/readonly-role.js` is stale build output.

From T02's evaluation:
- `init.sh` says "did not become healthy within 60s" when a port is taken, although it fails at once.
- Each `./init.sh` recreates `api`, `operator` and `web`, which matters if the operator keeps state in memory.
- `.claude/settings.json` allows `./init.sh`, but `permissions.md` does not list it.
- The database commands do not check that the server at the configured address is this project's Postgres.

From earlier tasks:
- Failing api and operator scripts also print a misleading pnpm `node_modules missing` warning.
- `logger.error('x', 'y', err)` and `logger.error('x', { a: 1 }, err)` drop the Error.
- `Bearer "x"`, `password = x`, `password= x` and the tail of `password="ab\"x"` are not redacted.
- `new URL` errors keep the password in `input` when it holds `#`, or when the URL has no scheme.
- A merged object with its own `toJSON`, as in `logger.error('x', obj)`, is written with the fields its `toJSON` leaves out.
  Fields with sensitive names are still redacted.
- The `toJSON` of an Error is never called, so an HTTP client's error in a field or a `cause` can write request data.
  Check this when an HTTP client is chosen.
- `logger.error(err)` overwrites the Error's own `level` field.
- `packages/shared/tsconfig.build.json` does not reset `customConditions`, which matters when a second shared package imports the logger.

From T05 and T29:
- The mock operator's `POST /payments` and `POST /reset` need no authentication, so a web page open on this machine could send them.
  Read in the code, not tried.
- After a restart of the operator its cursor positions start at 0 again, so a cursor from before can skip new payments.
  Read in the code, not run.
  Reconciliation should not keep a cursor between runs.
- The evaluator's guard refuses `curl -X`, so it cannot run the hand commands for the operator in "Run and verify".
- The log message of a failed reset joins two texts with no separator, "reset failed The database was reset, ...".

From T06's evaluation:
- The reset test in `e2e/operator-webhooks.spec.ts` waits 5 s, which equals the default webhook timeout.

From T07:
- For T08: under the `fail` scenario, creating a payment returns a `failed` payment.
- For T09 and T12: a resent webhook does not cancel an earlier one that is still retrying, so an older version of a payment can arrive after a newer one.
- A test in `e2e/operator-payments.spec.ts` resets only at the end of its body, so a failure midway leaves its payment in the operator.
- The test webhook receiver is partly duplicated between `webhooks.test.ts` and `scenarios.test.ts`, and the log reader between two e2e specs.

From T08:
- `POST /topups` accepts any `Content-Type` and needs no authentication, so a web page open on this machine could send it.
  Read in the code, not tried.
- A `DATABASE_URL` exported in the user's shell overrides `.env` for the `api` container.
  From Compose's precedence rules, not run.

From T09:
- The log line `webhook not credited` with `no_topup` names neither the payment id nor the reference, which makes a manual review harder.
- The filter `topups` in step b of the T09 verification also matches the folder name `no-lost-topups`, so every end-to-end spec ran three times.
- `docs/summaries/operator.md` still says that every webhook attempt ends with 404 until T09.
- `POST /webhooks` does not limit the size of the body.
  Read in the code, not tried.
- `webhook processing failed` is logged as `error` when the second transaction finds nothing to count, even when another processor already handled the event.
- When claiming the event for the second transaction fails, `webhook attempt not recorded` names no event.
- No test covers another processor handling or rescheduling an event between the two transactions.

From T10:
- `POST /orders` accepts any `Content-Type` and needs no authentication, so a web page open on this machine could spend the demo balance.
  Read in the code, not tried.

From T11:
- `GET /history` accepts a valid cursor with characters such as `!!!!` appended, because the base64url decoder skips them, although a bad cursor should get 400.
  Tried with `curl`: 200.
  The fix is in `readCursor` of `apps/api/src/history/cursor.ts`.

From T12:
- An unreadable payment in the operator's list is logged with the run id and the reason only, so nobody can tell which payment it was.
- For T19 and T20: each batch of a run reads all `pending` and `failed` top-ups by status, old `failed` ones included, then filters and sorts them.
  Read in the code, the query plan was not checked.
- A run logs nothing for a `failed` top-up older than 24 hours whose payment succeeded, so money taken and not credited would go unnoticed.
  It is final by the decision of 2026-12-26.

From T30 and T32:
- At 390 wide, the gap between title and badge is about 16 px on one-line History rows and about 8 px on two-line rows (`HistoryRow.vue`).
- At 390 wide, the header steps wrap and leave "history" alone on the second line (`AppHeader.vue`).
- "Run and verify" gives `chrome-devtools-axi emulate` for phone width, but no way back to `resize`, which fails while an emulation is active.
- The picture of an unknown catalog item is a fallback that no decision names.
- History shows raw reason codes such as `not_found` to the buyer, as the design does.
- A 500 from the API reads "No answer from the store" on the page.
- `pnpm test` failed on two slow runs, in `schema.db.test.ts` and `scenarios.test.ts`, and it was not reproduced.
  No time limit was changed.

From T31:
- In the Mock operator panel, "DEV TOOL" sits about 4 px closer to the title than in the mockup (`.dev` in `MockOperatorSection.vue` is `block`, the design uses `inline-block`).
- At 390 wide, the Recovered tag of a History row wraps under the name instead of beside it.
- No index serves `GET /reconciliation/runs?recovered=true`, so each open page may read back over many empty periodic runs every 2 s.
  For the load tasks.

From T33:
- At 1000 wide and less a run line fits in one row, so the run list shows about 8 lines and not about five.
- At 1366 x 768 the run list is cut in the padding of the 6th line, so five whole lines can look like the complete list.
- Clicking by element name on the page fails with `STALE_REF`, because the page re-reads every 2 s.
  Write future hand checks with keys, or with a new snapshot just before the click.

From T17:
- `lockBuyerRow` in `orders.db.test.ts` and a test in `history.db.test.ts` still write out by hand what `holdLock` now does.
- `reconciliation.db.test.ts`, `job.db.test.ts` and `topups.db.test.ts` each build their own fake operator beside `test-support/fake-operator.ts`.
- The comment in `headline-race.db.test.ts` says the owner only empties the tables and holds the row, but it also reads the waiting sessions.
- The `afterEach` of `headline-race.db.test.ts` awaits the requests, so a rejected one would skip the rest of the cleanup.

From T18:
- `topups.db.test.ts`, `orders.db.test.ts` and `history.db.test.ts` have their own `post` and `get` helpers, which `test-support/store-requests.ts` could replace.

From T19:
- The "payment during the run" line of `load/scenarios/reconciliation.ts` is judged even when the run did not answer 201, so it can read MET after a failed run.
- `balance()` in `load/scenarios/pay.ts` reads the database with no time limit of its own.
- 5xx and unanswered requests during the creation of data are printed and count toward no target.
- The debug-code grep of the Session Exit Checklist does not search `load/` or `e2e/`.

From T20:
- The stored balance drifts, and nothing repairs it, if code from before migration `0003` writes to an upgraded database. The upgrade steps cover the upgrade, not a return to old code.
- The load check reads the balance as the ledger sum and never compares `buyer.balance_cents` with it.
- No database rule keeps `buyer.balance_cents` from going below zero.
