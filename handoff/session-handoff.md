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

2026-12-26 13:08

## Done

- T01 is `done`: the pnpm workspace, TypeScript, ESLint, Prettier, Vitest, the app skeletons, and the redacting winston logger with 24 tests.
  It is committed as `chore: scaffold the workspace, tooling and redacting logger`.
- Filled in "Run and verify" in `AGENTS.md` with what exists today.
- Planned T22 (`bug`) and T23 (low-priority `chore`) from T01's evaluation, committed as `docs: plan follow-up tasks`.
- The Session Exit Checklist passed: build, typecheck, lint, format check, 24 tests, task list check, debug-code grep, `./init.sh`, and no env file tracked.

## In Progress

Nothing.
No task is `active` or `in_review`.
The commits are on `feat/foundation`, not pushed and not merged.

## Next Steps

1. Run T22 first, before T02. The user decided this.
   The "Order of work" in `docs/process/task-list.md` would pick T02, so follow this line instead.
2. In T22's detail, add a criterion that logging an Error's message and stack writes no secret and no connection string, because both can sit inside that text.
3. Then run T02.
   Start Docker first, because the daemon was not running in this session.
   T02's detail adds all four Compose services with health checks, see `docs/decisions/stack-and-tooling.md`.
4. T23 is low priority.
   Run it after the `integration` tasks and before `load`, because `load` waits for every earlier task to be done.

## Agent Sessions

- Main chat: `080f8558-2def-4dec-8b6d-f0c56f0db689`
- T01, planner (detail mode): `afb6ffe6a271f29fb`
- T01, generator: `ad35edde40d1554d6`
- T01, evaluator: `ab14ecd508f0961f1`
- T22 and T23, planner (backlog mode): `a3bbc8e1c4df7dbdb`

The agent runs that planned the backlog in an earlier session were not recorded here.

## Blockers And Decisions

Decided by the user on 2026-12-26:
- Docker Compose starts in T02, not in T01.
- Adding the T01 dependencies was approved.
- The findings of T01's evaluation are grouped: one `bug` task (T22) and one low-priority `chore` (T23).
  This replaces "one task per observation" for these findings.
- The missing favicon gets no task.
  Do not plan it again.
- T22 runs before T02.

Also decided in this session:
- TypeScript is pinned to `~6.0.3`, and log redaction goes by field name, see `docs/decisions/stack-and-tooling.md`.

To know:
- The checkout moved from `feat/foundation` to `main` during the session, and the reflog shows a `reset: moving to HEAD` a few minutes later.
  The main chat ran neither, and the cause is unknown.
  No change was lost.
  Check the branch before every commit.

Still valid from earlier sessions:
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
  A `bug` task for a failed task goes first.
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
- A finding outside the task becomes its own `bug` or `chore` task.
  Red lint, type check, format check and tests are fixed inside the current task.
- Every session removes the temporary files it made.
- The rounds of a task are counted along the whole chain of `fixes` links, and the third failed round blocks the task.
- `.claude/settings.json` has the key `cleanupPeriodDays`, so that old agent sessions are kept long enough to export.
  Check that Claude Code accepts it.
