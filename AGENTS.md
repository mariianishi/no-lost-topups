# No Lost Top-ups

A demo store where a buyer tops up a balance and pays for orders from it.
A mock payment operator reports top-ups by webhook, and the store recovers missed ones by reconciliation.

## Start of a session
1. Read `handoff/session-handoff.md` and every file it links.
2. Run `./init.sh` to install dependencies and start the stack, and fix anything it reports before starting work.
3. Read `task-list.json` and pick the next task, see [task-list.md](docs/process/task-list.md).
4. Read the docs that match the task, and skip the rest.

## End of a session
A session can finish only when every item of the exit checklist is checked.
The checklist is in [session-exit.md](docs/process/session-exit.md), imported here:

@docs/process/session-exit.md

## Rules

> **IMPORTANT:** This section, [loop.md](docs/process/loop.md) and [session-exit.md](docs/process/session-exit.md) are the single source of truth for rules.
> Other files and agent definitions point here and do not repeat them.
> If you add or change a rule, do it here or in one of those two files.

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

### Ask first
- Ask the user before any of these:
  - editing a protected file: `docs/decisions/`, `.claude/` with its permissions and hooks, `permissions.md`, `init.sh`, and `scripts/check-task-list.sh`
  - deleting data that is not test data, such as the demo database or a Docker volume
    The one exception is the evaluator's reset of the demo database, see "Database".
  - changing a requirement in `docs/task.md` or `docs/product.md`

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
  The one exception: end-to-end tests drive the running stack, and so write to the demo database, see `docs/decisions/testing-and-delivery.md`.
- Resetting the demo data uses the documented reset command, and asks first.
  The one exception: the evaluator has a standing approval for `pnpm run db:reset`, on the demo database `store` only.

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

## Task loop, planning and summaries
The rules for running the task loop, planning and summaries, and the agent roles, are in [loop.md](docs/process/loop.md), imported here:

@docs/process/loop.md

## Docs and harness
The list of docs and of the harness files is in [repo-map.md](docs/process/repo-map.md), imported here:

@docs/process/repo-map.md

## Run and verify
How to start, check, test and query the project is in [run-and-verify.md](docs/process/run-and-verify.md), imported here:

@docs/process/run-and-verify.md
