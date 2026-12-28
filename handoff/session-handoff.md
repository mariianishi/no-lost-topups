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

2026-12-28 12:23

## Done

- The `foundation` category is complete: T01 to T04 and T24 to T26 and T28 are `done`, T22 and T27 are `failed` and fixed, and T23 is `cancelled`.
- T03: the ledger module (`getBalance`, `appendLedgerEntry`) and migration `0002`, which checks each entry against its top-up or order.
  Commit `a38939f`.
- T04: Playwright, one page-load test in `e2e/`, and `pnpm run test:e2e`.
  Commit `415af8e`.
- `AGENTS.md` has the task loop rules: "Running the task loop", "Ask first", and new bug task limits.
  Commit `b98daf5`.
- `evaluator-approved.txt` is back to its header.
  Commit `f6433dd`.
- The `pnpm --filter` allow rules now name each package and its `build` or `typecheck` script in full, with tests in `check-command.test.mjs`.
  The Session Exit Checklist runs `pnpm run test:e2e`.
  Commit `341e8c8`.
- `docs/summaries/foundation.md` sums up the category, and "Category summaries" in `AGENTS.md` asks for one after each category.
  Commit `c4be312`.
- Pull request 1 is merged into `main`, by the main chat because the user asked for it: https://github.com/mariianishi/no-lost-topups/pull/1
- `main` is the default branch on GitHub, and `docs/initial-docs`, which held nothing that `main` lacked, is deleted locally and on GitHub.
- On `c4be312` these passed: build, typecheck, lint, format check, 387 tests, `pnpm run test:e2e`, the task list check, the debug-code grep (also run on `e2e/`) and the tracked `.env` check.
  `./init.sh` ended with `Ready`.
- No `bug` task was added in this session.

## In Progress

No task is `active` or `in_review`.

Left outside the repository by an earlier session, for the user to delete:
- scratch folders and files in `/private/tmp/claude-501/s/863658124525/scratchpad/`, some with a `.env` of placeholder values
- the Docker images of the scratch copies, such as `t02-fresh-api`

The stack of this project was left running.

`test-results/.last-run.json`, written by the last `pnpm run test:e2e` and ignored by git, is still there, because deleting it needs the user's yes.
The other temporary files of this session are deleted.

## Next Steps

1. Run the loop for `operator`: T05, T06 and T07, none of them detailed yet.
   Create `feat/operator` from `main`.
2. Find out why commands on the ask list ran without a prompt, see "Blockers And Decisions".

## Minor Findings

From T03:
- A top-up or order id that is not a UUID gives a wrapped Postgres error from `appendLedgerEntry`, not the "no such" refusal.
  Read in the code, not run.
  T09 should validate the operator's reference first.
- The `catalog_item_id` of a paid order can still change, and "Schema assumptions" does not name it.
- `docs/decisions/stack-and-tooling.md` has 173 lines, over the limit of 150.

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

## Agent Sessions

- Main chat: `bb649e68-db1f-4b7a-9b26-9274cdfcc14c`
- T03, generator: `af2fd054a4ffaac4e`
- T03, evaluator: `a3987a04dc25f7fc3`
- T04, planner (detail mode): `a98d1a423d18abed0`
- T04, generator: `a594854544852a5f5`
- T04, evaluator: `ac56609ccae7fa2b9`
- No task, web-fetch (read the Claude Code permission docs): `a1bf4ce46e8b2258c`

From earlier sessions:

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
- Main chat: `080f8558-2def-4dec-8b6d-f0c56f0db689`
- T01, planner (detail mode): `afb6ffe6a271f29fb`
- T01, generator: `ad35edde40d1554d6`
- T01, evaluator: `ab14ecd508f0961f1`
- T22 and T23, planner (backlog mode): `a3bbc8e1c4df7dbdb`
- T22, planner (detail mode): `a5d286ad0a2be3f0d`

The agent runs that planned the backlog in an earlier session were not recorded here.

## Blockers And Decisions

Decided by the user on 2026-12-28, in this session:
- The task loop rules in `AGENTS.md`: at most 2 `bug` tasks for one original task and 4 in one run, then stop.
  Ask before editing protected files, deleting non-test data or changing requirements.
- The "Schema assumptions" decision was updated for the ledger match check.
- Adding the dev dependency `@playwright/test` and downloading Chromium were approved.
- Removing the T03 lines from `evaluator-approved.txt` was approved.

- Narrowing the `pnpm --filter` rules, adding `pnpm run test:e2e` to the exit checklist, and opening the pull request.
- Later: push, make `main` the default branch, remove `docs/initial-docs`, and merge `feat/foundation`.
  The merge was asked for this once, and the rule that the user merges still holds.
- Each finished category gets a summary under `docs/`.

To know:
- The main chat ran commands outside the allow list in `permissions.md` without asking.
  From the ask list: `git push`, `rm`, and `gh-axi`, the last one at the user's request.
  Not listed: `python3`, `cp`, `mkdir`, `rmdir`, `sed`, `ps`, `cut`, `date`, `sort`, `uniq`, `diff`, `git -C`, `cat` with a redirect, and a web fetch from `code.claude.com`.
- The session ran in auto mode.
  The Claude Code docs say an ask rule still prompts there, and none appeared for `git push` or `rm`.
  The cause is not known.
  With the user's approval, the permission, sandbox, hook and auto mode keys of the user-level settings were read: they hold no allow or ask rule, no auto mode setting and only `SessionStart` hooks.
  There is no `.claude/settings.local.json`.
  Managed settings and plugin hooks were not checked, and `/permissions` shows which rules are loaded.
  Until this is known, ask in chat before a command on the ask list, and do not count on a prompt.
- The T04 evaluator's `./init.sh` with a redirect to a log was refused by its guard.
  It then ran plain `./init.sh`, the step as written.
- `appendLedgerEntry` needs the caller to roll back on an error, which matters for T09, T10 and T11.
- A `chrome-devtools-axi` bridge that has run since 2026-12-26 was left alone.

Still valid from earlier sessions:
- `cp .env.example .env` stays off the ask list, and the deny rule for `.env` stays.
  Only the user copies it.
- The user starts Docker themself.
- The evaluator runs only approved commands, enforced by a hook.
  Per-task extra commands go into `.claude/hooks/evaluator-approved.txt`, only with the user's approval.
- The guards' parsing of commands is not patched further.
- Postgres is on host port 5434, because other projects hold 5432 and 5433.
- How findings are sorted, the bug task limits and the order of work are in "Work" in the Rules in `AGENTS.md`.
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
