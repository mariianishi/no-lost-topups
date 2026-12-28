# Session Handoff

## Overview

This file passes context from one session to the next.

## How To Write

Read this file at the start of a session, and update it at the end.
Write one section for each of the headings below.
In **Blockers And Decisions**, write down every important decision made during the session.
This is a priority.
In **Last Session**, write the date and time when the session ended, in this format:

`YYYY-MM-DD HH:MM`

In **Agent Sessions**, add one line for each agent run: the task id, the role, and the session or agent id.
The user needs it to say which export file belongs to which agent.

## Last Session

2026-12-28 11:17

## Done

- T27 (`bug`) stays `failed`, and T28, its fix, is `done`, so T27 counts as done.
  Both are committed as `fix: T27 and T28 refuse redirecting database URLs and query Postgres through a script`.
- Database URLs with parameters are refused, and `db:setup` and `db:reset` check the connected database.
- Agents query with `./scripts/db-query.sh`, the only allow rule for a query, and a hook refuses the direct `psql` commands it can read.
- Before that commit these passed: build, typecheck, lint, format check, 347 tests, the task list check, the debug-code grep and `./init.sh`.

- T22 (`bug`) stays `failed`, and T24, its fix, is `done`.
- T02 is `done`: the Compose stack, the schema and seed, the test database guard, `db:setup` and `db:reset`.
- T25 (`bug`) is `done`: a malformed database URL no longer prints part of its password.
- T26 is `done`: the app connects as `store_app`, `store_owner` owns the databases, `postgres` only creates roles and databases, and `agent_readonly` reads.
- The evaluator has a command guard, a `PreToolUse` hook in `.claude/hooks/` that runs only allowed and approved commands.
- The planner detailed T03, including the check that a ledger entry matches its top-up or order, as composite foreign keys.
- `AGENTS.md` has new rules: a summary per passed task in `docs/summaries/`, one commit per task with its fixes, then push.
- T02, T25 and T26 are one commit, because they edit the same files.
  The guard is a second commit.
  `feat/foundation` is pushed after this handoff, no pull request is open and nothing is merged.
- Before the commits these passed: build, typecheck, lint, format check, 266 tests, the task list check, the debug-code grep and `./init.sh`, and only `.env.example` is tracked.

## In Progress

No task is `active` or `in_review`.

Left outside the repository, for the user to delete:
- scratch folders and files in `/private/tmp/claude-501/s/863658124525/scratchpad/`, some with a `.env` of placeholder values
- the Docker images of the scratch copies, such as `t02-fresh-api`

The stack of this project was left running.

## Next Steps

1. Ask the user whether to narrow the `pnpm --filter *` allow rules, the first item under "Minor Findings".
2. Run T03, the ledger module.
   It is detailed, and its data model and schema decision go into `docs/architecture.md` and `docs/decisions/`.
   `store_app` cannot use `FOR UPDATE` or `FOR SHARE` on `ledger_entry`, because it has no UPDATE there.
   Its `verification` queries with direct `psql`, which is no longer pre-approved: the generator and the main chat use `./scripts/db-query.sh`, and the evaluator has the exact commands in `evaluator-approved.txt`.
   Empty that file back to its header when T03 is done.

## Minor Findings

From T27 and T28:
- The `pnpm --filter * run`, `typecheck`, `lint` and `test` allow rules also match `pnpm --filter <package> exec ...`, which can run `psql` as any user.
  Inferred from the rules, not run.
- Both command guards read a command before the shell expands braces.
  In the evaluator's guard this also lets `find . {-delete,}` through, by reading.
- The project guard misses launchers it does not list, such as `stdbuf`, and refuses some reading commands, such as a search for escaped backticks with `psql`.
- The `select count(*)` line in `evaluator-approved.txt` acts as a wildcard.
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

## Agent Sessions

- Main chat: `dd264de4-12e9-4a0c-8e0a-ade25b859b26`
- T22, generator: `ab1fc28017f39a0b8`
- T22, evaluator: `a7040b440c0b0719f`
- T24, planner (detail mode): `a5910b0a41768efb6`
- T24, generator: `a0667e6ad3c4af37c`
- T24, evaluator: `ae9f5a2930fb37296`
- T02, planner (detail mode), stopped by the user: `a7b1ea8b004b36b63`
- T02, planner (detail mode), stopped by the user: `af9186d895e4c108c`
- T02, planner (detail mode): `a53f31040e55e2d40`
- T02, generator: `abeddf5952b8e5041`
- T02, evaluator: `ac4e873bba0542b77`
- T25, planner (detail mode): `a6c7cf8ed9f08a615`
- T25, generator: `a3b4ca1f8da556acd`
- T25, evaluator: `a0e78d7b50a59d69b`
- T26, planner (detail mode): `a00f0ac047323cf0b`
- T26, generator: `a12d35f8938f3b9cc`
- T26, evaluator: `a8b1d5a1b831c03d7`
- T03, planner (detail mode): `a45568a346726b7cf`
- T27, planner (detail mode): `a93ebe3092e253e3e`
- T27, generator: `a846333ace86ea868`
- T27, evaluator: `a2766d8e2180e1036`
- T28, planner (detail mode): `a6c0af062aed678b0`
- T28, evaluator: `a2c19dc8a3d1085de`

From earlier sessions:

- Main chat: `080f8558-2def-4dec-8b6d-f0c56f0db689`
- T01, planner (detail mode): `afb6ffe6a271f29fb`
- T01, generator: `ad35edde40d1554d6`
- T01, evaluator: `ab14ecd508f0961f1`
- T22 and T23, planner (backlog mode): `a3bbc8e1c4df7dbdb`
- T22, planner (detail mode): `a5d286ad0a2be3f0d`

The agent runs that planned the backlog in an earlier session were not recorded here.

## Blockers And Decisions

Decided by the user on 2026-12-26, in this session:
- Declaring `@types/node` in the apps was approved.
- The logging decision was updated for the Error text redaction.
- The `@no-lost-topups/source` export condition is recorded as a decision.
- The scratch copy, `node -e` and probe commands were approved for the T22 chain only.
- The user starts Docker themself.
- For T02: the packages `postgres`, `neverthrow`, `hono` and `@hono/node-server`, the images `postgres:18-alpine` and `node:26-alpine`, the verification commands, and edits to `init.sh`, `docs/decisions/` and the permission lists.
- T02 design: Hono, Postgres 18, `vite preview`, ports 5173, 3000 and 3001.
  Postgres moved to host port 5434, because other projects hold 5432 and 5433.
  The T02 `verification` still says 5432, because a detailed entry cannot be edited.
- Two database roles replace the superuser connection (T26).
- The ledger match check and its test are part of T03.
- The evaluator runs only approved commands, enforced by a hook.
  Per-task extra commands go into `.claude/hooks/evaluator-approved.txt`, only with the user's approval.
- `cp .env.example .env` stays off the ask list, and the deny rule for `.env` stays.
  Only the user copies it.
- The task summary rule, and commit and push after a passed feature and its fixes.

Decided by the user later in the same session:
- A third bug task, T27, for the two T26 findings, with the change to the permission setup.
- A fourth, T28, after T27 failed, kept minimal: the script and the allow rule.
  The guards' parsing is not patched further.

To know:
- Four `bug` tasks were added in this run (T24, T25, T27, T28), so ask before adding another.
- The T27 generator used `python3` and `sed` although told to use only allowed commands.
- The main chat ran `chmod +x` on the new script, which is not on the allow list.
- The main chat implemented T28 itself, because it is all harness files.
- The T02 generator's first test and database commands tried to log in to another project's Postgres on 5432 with the placeholder password.
  The logins failed, so nothing was written.
- The T02 evaluator went beyond the approved list, which led to the guard.
- The T26 generator removed `apps/api/src/db/readonly-role.ts` with `rm`, which is on the ask list.
  It was uncommitted T02 work, now split into `roles.ts` and `grants.ts`.
- The logger searches slightly more text than "Error text", which is what the user approved.
  The logging decision describes it.
- Agents' `rm -rf` in the scratchpad is denied, so do not plan a verification that needs a delete.
- Agents and the main chat used `python3`, `sed`, `mkdir` and similar commands, which are not on the allow list in `permissions.md`.

Still valid from earlier sessions:
- Docker Compose starts in T02.
- How findings are sorted, the limit of 2 new `bug` tasks in one run, and the order of work are in "Work" in the Rules in `AGENTS.md`.
- The missing favicon gets no task.
  Do not plan it again.
- TypeScript is pinned to `~6.0.3`, and log redaction goes by field name and, in Error text, by shape, see `docs/decisions/stack-and-tooling.md`.
- The checkout once moved from `feat/foundation` to `main` with no command from the main chat, so check the branch before every commit.
- A cancelled task that was never detailed may keep empty `verification` and `criteria`.
- Definition of done has three stages, written in `docs/process/verification.md`.
  Evidence of each stage goes in `task-list.json`.
- Task states are `planned`, `active`, `in_review`, `blocked`, `failed`, `done`, `cancelled`, see `docs/process/task-list.md`.
- `AGENTS.md` "Rules" is the single source of truth for rules.
  Other files point to it.
  The instructions live in `AGENTS.md`, and `CLAUDE.md` only imports it.
- Error handling for the evaluator lives in `.claude/agents/evaluator.md`.
- `task-list.json` is the only place where tasks are tracked, and `./scripts/check-task-list.sh` checks it.
  There is no separate progress file.
- Commands that agents may run are listed in `permissions.md`, and anything else needs asking.
  `.claude/settings.json` applies the same lists, so keep them in sync.
- Every task has a `category`: foundation, operator, api, reconciliation, web, integration, load, delivery, in that order.
  A planned `bug` task runs before other planned tasks.
- A session can finish only when the Session Exit Checklist in `AGENTS.md` is fully checked.
- The handoff lives in `handoff/`.
  Only the main chat writes it, and the other agents read it for context.
  It is rewritten each session, and its history is in git.
- The README is written only by a `delivery` task, after the app runs, following `docs/process/readme-outline.md`.
  The export of AI session history is done by the user by hand, so it has no task.
- The headline check is a race between a late webhook and reconciliation on the same top-up.
  Three more race checks are part of the suite: duplicate webhook, button versus timer, stale failed webhook versus reconciliation.
  See `docs/decisions/testing-and-delivery.md`.
- The requirements table must have a task id in every row, except a requirement marked `by user`.
- The load targets are accepted, with a webhook burst of 200 per second.
  High load work starts only when all categories before `load` are done.
- Security: the real env file is never committed, and only `.env.example` with placeholders is committed.
  The rules are in `AGENTS.md` "Security".
- Logging uses winston as JSON lines.
  Agents have read-only database access (`agent_readonly`) and fix data only through a `bug` task.
- Webhooks older than 5 minutes are rejected (401, not saved).
  Unreadable events become invalid at once, failing events are retried with backoff and become stuck after 5 attempts.
- Git: one branch per category, named `feat/<category>`, created from `main`.
  One commit per passed task with its related fixes, then push, and the handoff in its own last commit.
  The user merges.
- End-to-end tests use Playwright, and `chrome-devtools-axi` is for the visual comparison, at 1366 x 768.
- The scopes of the roles are conventions.
  The main chat checks `git diff --stat`, `git status` and the validator after each agent run.
- A finding outside the task is sorted as serious or minor, see "Findings outside the task" in `docs/process/task-list.md`.
  Red lint, type check, format check and tests are fixed inside the current task.
- Every session removes the temporary files it made.
- The rounds of a task are counted along the whole chain of `fixes` links, and the third failed round blocks the task.
- `.claude/settings.json` has the key `cleanupPeriodDays`, so that old agent sessions are kept long enough to export.
  Check that Claude Code accepts it.
