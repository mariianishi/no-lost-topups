# No Lost Top-ups

A demo store where a buyer tops up a balance and pays for orders from it.
A mock payment operator reports top-ups by webhook, and the store recovers missed ones by reconciliation.

## Start of a session
1. Read `handoff/session-handoff.md`.
2. Run `./init.sh` to install dependencies and start the stack, and fix anything it reports before starting work.
3. Read `task-list.json` and pick the next task, see [task-list.md](docs/process/task-list.md).
4. Read the docs that match the task, and skip the rest.

## End of a session
A session can finish only when every item of the exit checklist is checked, in this order.
Run each command and read its output, and do not check an item from memory.

### Session Exit Checklist
- [ ] Build passes: `pnpm run build`, and `pnpm run typecheck`, `pnpm run lint` and `pnpm run format:check` report no errors and no warnings.
- [ ] All tests pass: `pnpm test`, and `pnpm run test:e2e`.
  The end-to-end check needs the stack from `./init.sh`, and the browser described in "Run and verify".
- [ ] `task-list.json` is updated: every task you touched has its correct `state` and its `evidence`, and no more than one task is `active` or `in_review`.
  `./scripts/check-task-list.sh` passes.
- [ ] No debug code remains.
  `pnpm run lint` enforces `no-console`, `no-debugger` and `no-warning-comments`.
  `grep -rnE "console\.log|debugger|TODO|FIXME" apps packages scripts --include='*.ts' --include='*.mts' --include='*.js' --include='*.mjs' --include='*.vue' --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=build` finds nothing.
  There is no commented-out code.
- [ ] No temporary file is left behind.
  Every file made only for the tasks of this session is deleted or cleaned up: scratch scripts, screenshots, logs, dumps, test output, and the data a test created in the stack.
  `git status` lists no untracked file that is not part of the work.
  A file that a later task still needs stays, and the handoff names it with the reason.
  Files that belong to other tasks or to the user are never deleted.
- [ ] The standard startup path works: `./init.sh` starts every service defined in `docker-compose.yml` and waits until each one is healthy, or running if it has no health check.
  Health checks apply only to services that exist.
- [ ] The docs match the code: "Run and verify" in this file, and any doc that a change made wrong.
- [ ] No secret is committed: `git ls-files | grep -E '(^|/)\.env' | grep -v '\.env\.example$'` prints nothing, and the staged diff has no password, key, or token.
- [ ] Every change except the handoff is committed, or the uncommitted files are listed in the handoff with the reason.
- [ ] `handoff/session-handoff.md` is rewritten last, following the instructions inside it, and committed as `docs: update handoff`.

If an item cannot be checked, do not finish the session.
Fix it, or set the task `blocked` with the reason, tell the user, and write it in the handoff.
Before the project has a `package.json`, the items that need code are skipped, and the handoff says so.

## Rules

> **IMPORTANT:** This section is the single source of truth for rules.
> Other files and agent definitions point here and do not repeat them.
> If you add or change a rule, do it here.

### Work
- Work on one feature at a time.
- Keep changes within the selected feature scope unless a blocker forces a narrow supporting fix, and name that fix in the report.
- Do not add a feature or security hardening that no current task asks for.
  Note the idea in the handoff under **Minor Findings**, for later.
  A serious finding, as defined below, still gets its `bug` task.
- Do not mark a feature complete just because code was added.
  A task is `done` only after it passes [verification.md](docs/process/verification.md).
- Do not silently change verification rules during implementation.
  If a `verification` is wrong, say so, and ask the user before changing it.
- Prefer durable repo artifacts over chat summaries.
- A bug task starts by reproducing the bug end to end, as an end user would see it.
- Fix lint errors, failing tests, and flaky tests when you see them, even if another change caused them.
- Any other problem found outside the task is not fixed inside it.
  The evaluator lists it as an observation, and the main chat sorts it, see "Findings outside the task" in [task-list.md](docs/process/task-list.md#findings-outside-the-task):
  - Serious: it breaks a check or a test, breaks a money rule, or blocks a later task.
    All serious findings of one evaluator report go into one `bug` task.
  - Minor: everything else.
    It gets no task, and is listed in the handoff.
- Within the limits below, the main chat does not ask the user before adding a `bug` task for serious findings.
  It names each new task in its report.
- A run is one session of the main chat.
- At most 2 new `bug` tasks for one original task, and 4 in one run, fixes for failed tasks included.
  The `bug` tasks for an original task are the fixes along its `fixes` chain, and those for the serious findings of their evaluations and its own.
  Before going over either limit, stop and tell the user.
- A planned `bug` task runs before every other planned task, see "Order of work" in [task-list.md](docs/process/task-list.md#order-of-work).
- The scopes of the roles are conventions, not enforced by the harness.
  After each agent run, the main chat checks `git diff --stat` and `git status` against the scope of the role, and `./scripts/check-task-list.sh` after any change of `task-list.json`.
- Keep temporary files out of the repository: use the scratchpad directory, and delete what you made for a task when the task is finished.

### Running the task loop
- When the user asks to run the loop for a category, go task by task, by "The Loop" below, until the category is complete.
  Then stop and wait for the user.
- A category is complete when each of its tasks is `done`, `cancelled`, or `failed` and fixed.
  A `bug` task raised during the loop is part of it, whatever its category.
- When the loop ends, or stops early, report what was pushed and what is still open.

### Ask first
- Ask the user before any of these:
  - editing a protected file: `docs/decisions/`, `.claude/` with its permissions and hooks, `permissions.md`, `init.sh`, and `scripts/check-task-list.sh`
  - deleting data that is not test data, such as the demo database or a Docker volume
  - changing a requirement in `docs/task.md` or `docs/product.md`

### Planning
- After tasks are planned, the main chat shows the user a table with one row per requirement and the ids of the tasks that cover it.
  The columns are Requirement, Source, and Task ids.
- The requirements come from `docs/task.md` and `docs/product.md`:
  - every item under "Должен включать", "Ожидаемое поведение" and "Что приложить" in `docs/task.md`
  - the sentence in the general part of `docs/task.md` that the service must handle different loads, which the `load` category covers
  - every core feature, expected behavior, and constraint in `docs/product.md`
- No requirement may be left empty.
  A row with no task id means a task is missing: plan it, or ask the user to drop the requirement openly.
  The only exception is a requirement the user says they handle themselves.
  Mark it `by user`, with the reason, and do not plan a task for it.
  Today this is the export of the AI session history.
- Show the table again whenever tasks are added or cancelled.

### Docs and scope
- The docs are the source of truth.
  If code and docs disagree, stop and ask, or fix a doc other than the requirements in the same change as a decision.
- Only what `docs/product.md` lists, and what "Что приложить" in `docs/task.md` asks to deliver, is in scope.
- When behavior is undefined and you choose a reasonable option, record the assumption as a decision in `docs/decisions/` in the same change.
  The `delivery` task collects the assumptions into the README.
- Before any change that touches a balance, a ledger entry, a top-up, or an order, read the invariants in `docs/architecture.md`, sections "Key invariants" and "Design guardrails for load", and the constraints in `docs/product.md`, section "Constraints".

### Security
- Never commit `.env`, and never commit a real secret, key, token, or password.
  Real values live only in `.env`, which `.gitignore` excludes.
- Only `.env.example` is committed, with placeholder values.
- Add every new environment variable to `.env.example` in the same change that starts using it.
- Do not read, print, or copy the values of `.env`, and do not put a secret in code, docs, tests, logs, evidence, or an error report.
- Tests and docs use test-only values.
- Do not force-add an ignored file, for example with `git add -f`.
- Logs are JSON lines from the shared winston logger.
  Never log a signature, a secret, a password, a token, or a connection string.

### Database
- Agents have read-only access to the database.
  Query it with the `agent_readonly` role, and never run INSERT, UPDATE, DELETE, TRUNCATE, DROP, or ALTER against it by hand.
- Do not fix wrong data by editing it.
  Report it, and let a `bug` task fix it with a code change or a migration, through the loop.
- Tests write only to the one fixed test database, whose name ends with `_test`.
- Resetting the demo data uses the documented reset command, and asks first.

### Task summaries
- After each task passes evaluation, and before committing it, write `docs/summaries/<task ID>.md` in simple words:
  - What was built
  - How to try it myself: exact steps and expected results
  - Bugs found: cause, fix, and the test that covers it
  - What isn't tested, not finished, or a known limitation
- Keep it under one page.
  Only report what you actually ran or checked.

### Category summaries
- After a category is complete, see "Running the task loop", write `docs/summaries/<category>.md`, for example `docs/summaries/foundation.md`.
  It has the same four parts and the same limits as a task summary, for the category as a whole.
- Commit it on the category's branch as `docs: summarize the <category> category` and push it, before reporting the category as finished.

### Git
- Work for a category goes on its own branch, named `feat/<category>`, for example `feat/foundation`.
  Create it from `main`, the base branch.
  A `bug` task for a failed task goes on the branch of the failed task.
- One commit per task that passes, together with its related fixes, made by the main chat when the last of them is set `done`.
  The commit holds everything of them together: code, tests, docs, summaries and `task-list.json`.
- After the commit, the main chat pushes the feature branch.
  It never pushes `main`, and never force pushes.
- Never commit or push work that is `failed` or `blocked`.
- A `failed` task and the `bug` task that fixes it are committed together, in one commit, only when the fix passes.
  The message names both ids, for example `fix: T07 and T22 retry the operator call on a timeout`.
- Never discard uncommitted changes, for example with `git checkout -- <file>`, `git restore`, `git reset --hard` or `git stash drop`.
  Work that is not committed yet is the only copy of that work.
- The handoff is committed last, in its own commit.
- Never commit implementation work on the base branch, and never merge a branch yourself.
  The user merges.

### Writing and commits
- Never use the em dash.
  Use "-".
- In Markdown, put each full sentence on its own line.
- Commit messages follow `type: subject`, for example `feat: add webhook receiver`.
- Do not add an agent as co-author in commit messages.
- Never edit `CHANGELOG.md` or any generated file by hand.

### Commands
- Allowed and forbidden commands are in `permissions.md`, and `.claude/settings.json` applies the same lists in the harness.
  Keep the two in sync when you change one.
- Ask before running anything that is not listed.

## Docs
- `docs/task.md`: the original assignment, in Russian.
  It is the source of the requirements.
  `docs/product.md` is our interpretation of it.
- `docs/product.md`: what the product does, statuses, constraints, scope.
- `docs/architecture.md`: parts, stack, repository layout, flows, data model, invariants, tests, load guardrails.
- `docs/decisions/README.md`: index of decisions, one file per category.
  Read only the category you need.
- `docs/design/README.md`: UI design reference and its differences from product.md.
- `docs/process/task-list.md`: the entries and states of `task-list.json`.
- `docs/process/verification.md`: the definition of done, in three stages.
- `docs/process/readme-outline.md`: the approved outline of the README, for the `delivery` task.

## Run and verify
There is a stack to run: Postgres, the store API, the mock operator and the web app, in Docker Compose.
The API and the operator only answer a health check so far, and the web page is a placeholder.
Every command here was run from the repository root.
The Node and pnpm versions are pinned in the root `package.json`.

Install and start:
- `./init.sh` checks the tools, creates `.env` from `.env.example` if it is missing, installs from the lockfile, starts Postgres, sets up both databases, starts the other services and waits until all are healthy.
- `pnpm install` installs after a dependency change.
- `docker compose down` stops the stack and keeps the data.
- `docker compose down -v` also deletes the data, so ask first.

Addresses, on 127.0.0.1 only:
- web app `http://localhost:5173/`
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
- `pnpm exec vitest run packages/shared/src/logger.test.ts` runs a single test file.

End-to-end check, in a real browser against the running stack, in this order:
1. `./init.sh` starts the stack.
   The check starts no server of its own, and fails with `ERR_CONNECTION_REFUSED` when the stack is down.
2. `pnpm exec playwright install chromium` downloads the browser, once per machine and again after a Playwright version change.
   It is a network call to a host that is not `localhost`, so ask first.
3. `pnpm run test:e2e` runs the tests in `e2e/` in Chromium at 1366 x 768.
   `pnpm test` does not include them.

A failed run leaves its details in `test-results/`, which git ignores.

Data and logs:
- `pnpm run db:reset` restores the seed data of the demo database, so ask first.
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
A database URL takes no `?` parameters, and all of them must write the same host and port, or `./init.sh` fails.
A `.env` or a database volume from before the `store_app` role does not work: run `cp .env.example .env`, which only the user can, and `docker compose down -v`.

Not available yet, and added by the task that creates it, with commands that were run:
- driving the UI in a browser by hand
- resetting the mock operator to a clean state

When the README exists, this section links to it and does not repeat its commands.
Keep `init.sh` and `.claude/settings.json` in line with what is written here.
Update this section in the same change whenever one of these commands changes.

## Agent Roles

| Role          | Responsibility                                                                 |
| ------------- | ------------------------------------------------------------------------------ |
| **Planner**   | Define acceptance criteria, scope boundaries, and rubric before implementation |
| **Generator** | Implement the component based on planner specification                         |
| **Evaluator** | Review implementation against acceptance criteria and rubric                   |

The main chat is not one of the three roles.
It runs the loop, passes each report to the next agent, sets the `state` in `task-list.json`, and is the only one that writes `handoff/session-handoff.md`.

### The Loop

Each role is a subagent, defined in `.claude/agents/`.
The main chat passes each report to the next agent, including the planner's criteria and rubric.

The planner works in two modes, see "Planning modes" in [task-list.md](docs/process/task-list.md#planning-modes).

1. The main chat plans the backlog first, with the planner in backlog mode.
   It asks the planner for one category at a time, in the order in [task-list.md](docs/process/task-list.md#categories), and the planner adds the tasks of that category to `task-list.json` with state `planned`, and with only `id`, `type`, `category` and `behavior` filled in.
   Then the main chat shows the requirements table, see "Planning" in the Rules.
   Later, a failed task gets a new `bug` task from the planner.
2. The main chat picks the next task by the "Order of work" in [task-list.md](docs/process/task-list.md#order-of-work).
   It asks the planner in detail mode to fill in `verification` and `criteria` for that task only, and runs `./scripts/check-task-list.sh`.
   Then it sets the task `active`, and the generator implements it.
3. When the generator reports it is finished, the main chat checks `git diff --stat` against the generator's scope and the task's `criteria.scope`.
   It updates the docs that the generator listed, with commands that were really run.
   Then it sets the task `in_review`, and the evaluator checks it.
4. If the evaluator finds an error or a bug, it writes an error report, in the format in `.claude/agents/evaluator.md`.
   The main chat sets the task `failed`, with the error report as evidence, and passes the report to the planner.
   It commits nothing, and keeps the uncommitted work of the failed task for the fix.
5. The planner plans the fix, adds it as a new `bug` task with `fixes` pointing to the failed task, in detail mode, because it is the next task, and the loop starts again.
   When that `bug` task is `done`, the failed task counts as done, and its state stays `failed`.
6. When the evaluator passes the task, the main chat writes the evidence and sets the task `done`.
   It commits the code, tests, docs and `task-list.json` of the task in one commit, with a message in the form `type: subject`, see "Git" in the Rules.
   For a `bug` task that fixes a failed task, the commit also holds the failed task, and the message names both ids.
7. The main chat sorts the observations of the evaluator, see "Work" in the Rules.
   It passes the serious ones to the planner, who adds and details one `bug` task for them.
   It lists the minor ones in the handoff.
8. After every change of `task-list.json`, the main chat runs `./scripts/check-task-list.sh`.
9. The main chat notes in the handoff which agent session worked on which task, so the user can name the export file of each agent.

Stop the loop and ask the user, and set the task `blocked` with the reason:

- after 3 failed rounds in the same chain of `fixes` links, see "Rounds" in [task-list.md](docs/process/task-list.md#rounds)
- when a check cannot be run
- before a `bug` task that would go over a limit, see "Work" in the Rules

The states and their rules are in [task-list.md](docs/process/task-list.md).

## Harness
- `.claude/settings.json`: permissions (allow, ask, deny).
- `.claude/agents/`: the planner, generator and evaluator subagents.
- `.claude/hooks/`: the guard that refuses the direct `psql` commands it can read other than an `agent_readonly` query, the guard that holds the evaluator to the approved commands, and their tests.
- `init.sh`: installs dependencies, starts the stack with Docker Compose, and waits until every service defined in the compose file is healthy.
- `scripts/db-query.sh`: queries the stack's databases as `agent_readonly`.
- `scripts/check-task-list.sh`: checks `task-list.json` against the rules in `docs/process/task-list.md`, and compares it with the last commit.
- `permissions.md`: the same permission lists in words.
