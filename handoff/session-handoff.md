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

2026-12-26 17:31

## Done

- T22 (`bug`) failed its evaluation and stays `failed`: an Error with its own `toJSON` was logged with secrets unredacted.
- T24, the fix for T22, is `done`, so T22 counts as done.
  Both are committed as `fix: T22 and T24 type check app tests and log Errors with secrets redacted`.
  Errors are now logged with message, stack and cause, app tests type check, and `typecheck` and `lint` need no build.
- The user asked to push, and `feat/foundation` is on `origin`.
  No pull request is open and nothing is merged.
- The Session Exit Checklist passed: build, typecheck, lint, format check, 106 tests, task list check, debug-code grep, `./init.sh`, and no env file tracked.
  One exception: the scratch copies outside the repository are not deleted, see **In Progress**.

## In Progress

No task is `active` or `in_review`.

Scratch copies of the repository are still in `/private/tmp/claude-501/s/863658124525/scratchpad/`, with names starting `t22-`, `t24-`, `eval-` and `eval2-`, plus output files.
The deny rule for `rm -rf` refused the agents' delete, and the user will delete them by hand.
No later task needs them.

## Next Steps

1. Run T02.
   It is still `planned` and not detailed: the user stopped the planner twice, and no reason was given.
2. Start Docker Desktop first, because the daemon was not running in this session.
3. T02's detail adds all four Compose services with health checks, see `docs/decisions/stack-and-tooling.md`.
4. Before its generator starts, ask the user once for every approval T02 needs, such as new dependencies, image downloads and edits to `init.sh`.

## Minor Findings

- Failing api and operator scripts also print a misleading pnpm `node_modules missing` warning (from T01's evaluation).
- A test in an app that imports the shared package needs `pnpm run build` first, and without a new build it would likely run old code.
  Likely to matter from T02.
- `logger.error('x', 'y', err)` and `logger.error('x', { a: 1 }, err)` drop the Error.
- `Bearer "x"`, `password = x`, `password= x` and the tail of `password="ab\"x"` are not redacted.
- `new URL` errors keep the password in `input` when it holds `#`, or when the URL has no scheme.
- A merged object with its own `toJSON`, as in `logger.error('x', obj)`, is now written with the fields its `toJSON` leaves out.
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
- The `@no-lost-topups/source` export condition is recorded as a decision in `docs/decisions/stack-and-tooling.md`.
- The scratch copy, `node -e` and probe commands were approved for the T22 chain only.
- The user starts Docker themself.
- Push `feat/foundation`.

To know:
- The logger searches slightly more text than "Error text", which is what the user approved: every string of a line that an Error was merged into, or that has a `stack` field.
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
  One commit per done task, and the handoff in its own last commit.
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
