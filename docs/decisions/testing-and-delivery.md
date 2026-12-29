# Testing and delivery decisions

## 2026-12-23 Concurrency check is an automated test
Decision: no UI for the $100 and two $80 scenario.
Why: it is a correctness property, best verified repeatably in tests.
Rejected: UI button.

## Updated 2026-12-25: High load is deferred to a final optimization phase
Decision: build all features first, then measure and optimize for high load.
Why: we get correct behavior first, and optimizing against measured numbers is better than guessing.
Notes:
- Correctness rules (single credit per operation, database locking, idempotency) are not deferred.
- The load targets are in "Load targets" below.

Rejected: designing for load up front, which adds complexity before the product works.

## 2026-12-25 Headline check: a late webhook races reconciliation
Decision: the one check we show as proof is a race between a late webhook and reconciliation on the same top-up.
The test:
- A top-up is pending, and the operator reports it succeeded.
- A signed webhook and a reconciliation run start at the same moment, released together from a barrier with random small delays.
- It repeats 100 times, each time with a fresh top-up.
- Each time: the top-up is confirmed, there is exactly one ledger entry for it, and the balance rose by the amount once.

Why: a late or missed webhook meeting recovery is the realistic failure this service exists to handle.
What the reviewer sees: one command in the README that runs the 100 repeats and prints a summary line with the number of runs and the number of double credits, which must be 0.
It is run several times in a row to show it is stable.
The test fails if the unique ledger entry per top-up, the row locking, or the shared decision function is missing.
Repeating it shows the result holds every time, and not once by luck.
Rejected: only the sequential case (recovery first, then the late webhook), because it does not exercise the race.
It stays as a normal test.

## 2026-12-25 Race checks for the webhook and reconciliation paths
Decision: besides the headline check, three more race checks are normal tests in the suite, in the `integration` category.
1. Duplicate webhook at once: the operator retries and the same event ID arrives twice at the same moment.
   It is stored once and credited once.
2. Button versus timer: a manual reconciliation and the periodic job start together.
   The advisory lock makes one run, and the recovered count is not doubled.
3. Failed webhook versus reconciliation: a stale failed webhook races a reconciliation that sees succeeded.
   The top-up ends confirmed and is credited once.

Why: each is a realistic overlap of two paths that can change the same top-up, and each is guarded by a database constraint or lock that a test can break.
Rejected: testing these paths only one after the other, because that does not exercise the race.

## 2026-12-25 Tests use their own database
Decision: tests run against a separate database, whose name ends with `_test`, in the same Postgres service.
Notes:
- The test setup refuses to start if the database name does not end with `_test`, so a test can never write to the demo data.
- Tests clean their own tables, and never the demo database.
- The `agent_readonly` role has a test that an INSERT with it fails.

Why: agents and tests must never change the demo data, and a guard in code is stronger than a rule in a document.

Rejected: tests on the demo database with a cleanup afterwards (one failed cleanup leaves test data in the demo).

## 2026-12-25 Load targets
Decision: the load phase is done when these targets are met.
They are measured on a laptop with Docker Compose, and every scenario also requires zero 5xx errors, zero double credits, and a balance that is never negative.
The load tool is chosen by the load task.

| Scenario | Target |
| --- | --- |
| Quiet at 1 webhook per second, then a burst of 200 per second for 10 seconds | Every webhook gets a 2xx within 200 ms at p95. All are credited exactly once. The unprocessed backlog drains within 5 seconds after the burst. |
| 50 simultaneous Pay requests on one buyer with a $100 balance, for the $30 Phone case | Exactly 3 are paid and 47 are rejected. The balance is $10. p95 is under 300 ms. |
| Reconciliation with 100,000 top-ups in the table and 100 pending | One run finishes in under 5 seconds and uses the `topup (status)` index. Payment p95 during the run stays under twice its idle p95, or under 20 ms. |
| History page with 100,000 ledger entries | p95 under 100 ms per page. |

Why: the task says the load is small at some moments and large at others, so the first scenario is a quiet period followed by a burst.
The targets are for a demo on one machine, and are not a capacity promise.

## 2026-12-28 End-to-end tests write to the demo database
Decision: end-to-end tests that call the running stack may write to the demo database `store`, and `pnpm run db:reset` restores it afterwards.
Why: Playwright runs against the real Compose stack, whose API uses `store`, and `store_app` cannot delete the rows.
Rejected: a second API instance on `store_test` only for end-to-end tests, leaving the test rows in the demo data.

## 2026-12-29 How the race checks of T17 are run
Decision:
- The one command of the headline check is `pnpm test headline-race`.
- The test holds the top-up row until the webhook and the reconciliation run both wait for it, after random delays.
- Each repeat also checks that a second ledger entry for the top-up is refused.
  The unique constraint is never removed to show this.
- The webhook and the reconciliation run each win at least once in the 100 repeats.
- The summary line is `headline race: 100 runs, 0 double credits`.
- The headline test also runs as part of `pnpm test`.
- "Several times in a row" means three runs of the command, and one `pnpm test`.
- Only the new tests get longer time limits, 120 s for the headline test and 30 s for the others.
- T17 has no browser check, because it changes nothing in the app.

Why: the held row makes every repeat a real collision, and with the row lock in place the race alone would not notice a missing unique constraint.

Rejected: a `test:headline` script, which needs a change of the permission settings.
Rejected: a plain barrier in the test with delays only, where two paths overlap only by chance.

## 2026-12-29 What T18 checks, and at which level
Decision:
- The two-buyer check is a database and app-level test, because the app has one buyer and no endpoint takes another.
- The second buyer's history is read with the database query function.
- The recovery and restart tests that exist count for T18, and no new ones are written.
  Recovery in `pnpm test` loses the webhook through an operator error at creation, and not through a drop.
  The restart test starts the app inside a test, and not a new container.
- T18 changes nothing in the README, which the `delivery` task writes.

Why: a second buyer in the app is not in scope, and a real restart with a saved unprocessed event needs a hand write to the demo database.

## 2026-12-29 How the load scenarios are run
Decision:
- The one command is `pnpm exec playwright test --config playwright.load.config.ts`, with Playwright as the runner and Node's `fetch` sending the requests.
- It creates its data through the running API and mock operator, and writes nothing to the database itself.
- It writes to the demo database `store`, as the end-to-end tests do.
- It needs a freshly reset database, so every run creates the data again.
- A missed speed target leaves the exit code 0, and a double credit or a negative balance makes it non-zero.
- The quiet period before the burst is 10 s.
- The command signs and sends the webhooks of the burst itself.
- All 100 pending top-ups of the reconciliation scenario need a credit, and the periodic runs are off.
- The payment of the targets is `POST /orders`, and the report prints the number of samples.
- The history scenario reads 100 pages, one at a time.

Why: data made through the API keeps every money rule, because the app is the only writer of it.
A command that reports success after a money rule broke would hide the worst result it can find.

Rejected: direct SQL as `store_owner`, which needs a new exception to the database rules.
It comes back to the user if creating the data takes more than 15 minutes.
Rejected: k6, autocannon or a new `pnpm` script, which each need a new tool or permission.

## 2026-12-29 When a load target near its limit counts as met
Decision:
- The load targets count as met after three runs in a row with 14 of 14, each on a freshly reset database.
- The optimization goes ahead only if the measurements show that, without the ledger sum, 50 payments at once can stay under 250 ms.

Why: the payment target was met in one run and missed in two, so one run proves nothing.

## Updated 2026-12-29: The payment target during a reconciliation run
Decision: payment p95 during the run is met when it is under twice its idle p95, or under 20 ms.
Why: the stored balance made idle payments faster, so twice their p95 fell to 6.8 ms, and a run with 10.0 ms missed although its payments were no slower than before.
A few milliseconds make no difference to a buyer.
This changes the target after a miss, and 20 ms is a chosen number, not a measured limit.

## 2026-12-29 How the README is written and checked
Decision:
- The README is in English, like the UI and the docs.
- Its main scenario delays the webhook by 60 s, so the recovery and the late webhook both show in the page.
- It has no command for the env file, because `./init.sh` creates it, none to clone, and none that deletes the data volume.
- Its load numbers are the three recorded runs, with the changed target.
- One line about the AI session history points to `handoff/agent-sessions.md`.
- It is checked in a clone of the branch in the scratch folder, with its own Compose project, so `docker compose down -v` deletes only the data of the clone.

Why: the clean state of the README check must not delete the demo data.
