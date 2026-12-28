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

From T06, for the planner when it details T09:
- `e2e/operator-webhooks.spec.ts` relies on the API answering 404 to `POST /webhooks`, so T09 must change that test.
  Check `e2e/operator-scenarios.spec.ts` too, which reads the attempts from the operator's log.
- The `api` service in `docker-compose.yml` needs the same `WEBHOOK_SECRET` fallback as `operator`.

From T06's evaluation:
- The reset test in `e2e/operator-webhooks.spec.ts` waits 5 s, which equals the default webhook timeout.

From T07:
- For T08: under the `fail` scenario, creating a payment returns a `failed` payment.
- For T09 and T12: a resent webhook does not cancel an earlier one that is still retrying, so an older version of a payment can arrive after a newer one.
- A test in `e2e/operator-payments.spec.ts` resets only at the end of its body, so a failure midway leaves its payment in the operator.
- For T16: the browser needs a way to reach the operator.
- The test webhook receiver is partly duplicated between `webhooks.test.ts` and `scenarios.test.ts`, and the log reader between two e2e specs.
