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

2026-12-25 15:05

## Done

- Wrote the product, architecture, decisions and UI design docs.
- Added `AGENTS.md`, `task-list.json`, `handoff/session-handoff.md` and `permissions.md`.
- Added the harness: `.claude/settings.json`, the planner, generator and evaluator agents in `.claude/agents/`, and `init.sh`.
- Left `task-list.json` empty on purpose, tasks will be written later.
- Reviewed the harness and fixed the gaps it had:
  - added `scripts/check-task-list.sh`, which checks `task-list.json` and compares it with the last commit, and tested it on valid and broken files
  - added `depends_on` to the entries, the rule for findings outside a task, how rounds are counted, and who writes the docs of a foundation task
  - widened the generator's scope to the project configuration, and added the end-to-end reproduction of a bug to its workflow
  - added "Observations" to the evaluator's report, and the check for leftover temporary files
  - tightened `.claude/settings.json` and `permissions.md`: force pushes, `--no-verify`, `.env` access, `find -exec`, `curl`, `gh`, `chrome-devtools-axi`, and editing the harness itself
  - extended the Session Exit Checklist: `format:check`, a working debug-code `grep`, cleanup of temporary files, the secret check command, and the handoff commit
  - recorded the decisions for Playwright, pinned tool versions, the test database guard, and the ESLint rules against debug code
  - split every prose line in the docs so that each full sentence is on its own line

## In Progress

Nothing.
No code exists yet.
The harness changes of this session are committed as `chore: fix harness gaps`.

## Next Steps

1. Create the branch `feat/foundation` from `docs/initial-docs`.
2. Plan the backlog: ask the planner for one category at a time, in the order in `docs/process/task-list.md`, until every category has its tasks.
   Run `./scripts/check-task-list.sh` after each category.
3. Start with scaffolding, the schema and the ledger module, because everything else depends on them.
4. When the project is scaffolded, fill in "Run and verify" in `AGENTS.md`, with commands that were really run.
5. Check that the script names in `.claude/settings.json` match the scripts the scaffold creates: `test`, `test:e2e`, `format:check`, `typecheck`, `lint`, `build`.

## Agent Sessions

None yet.

## Blockers And Decisions

- Definition of done has three stages, written in `docs/process/verification.md`.
  Evidence of each stage goes in `task-list.json`.
- Task states are `planned`, `active`, `in_review`, `blocked`, `failed`, `done`, `cancelled`, see `docs/process/task-list.md`.
- `AGENTS.md` "Rules" is the single source of truth for rules.
  Other files point to it.
- Error handling for the evaluator lives in `.claude/agents/evaluator.md`.
- `task-list.json` is the only place where tasks are tracked, and `./scripts/check-task-list.sh` checks it.
- Commands that agents may run are listed in `permissions.md`, and anything else needs asking.
  `.claude/settings.json` applies the same lists, so keep them in sync.
- The instructions live in `AGENTS.md`.
  `CLAUDE.md` only imports it with `@AGENTS.md`, because Claude Code reads `CLAUDE.md`.
- Every task has a `category`: foundation, operator, api, reconciliation, web, integration, load, delivery, in that order.
  The main chat plans the whole backlog category by category, then runs tasks in that order.
  A `bug` task for a failed task goes first.
- A session can finish only when the Session Exit Checklist in `AGENTS.md` is fully checked.
- There is no separate progress file.
  The state of the work is in `task-list.json`, and the context for the next session is in this handoff.
- The handoff lives in `handoff/`.
  Only the main chat writes it, and the other agents read it for context.
  It is one file that is rewritten each session, and the history of earlier versions is in git.
- The README is written only by a `delivery` task, after the app runs.
  The export of AI session history is done by the user by hand, so it has no task.
- The headline check is a race between a late webhook and reconciliation on the same top-up, see `docs/decisions/testing-and-delivery.md`.
- The requirements table must have a task id in every row, except a requirement marked `by user`.
- The README outline is approved and saved in `docs/process/readme-outline.md`.
  The README itself is written only by the `delivery` task.
- The load targets are accepted, with a webhook burst of 200 per second, see `docs/decisions/testing-and-delivery.md`.
- Three more race checks are part of the suite: duplicate webhook, button versus timer, stale failed webhook versus reconciliation.
- Security: the real env file is never committed, `.gitignore` excludes it, and only `.env.example` with placeholders is committed.
  The rules are in `AGENTS.md` "Security", and `settings.json` denies reading, editing and printing the real env files.
- Logging uses winston as JSON lines, with secrets and signatures redacted by the logger.
  Agents have read-only database access (`agent_readonly`) and fix data only through a `bug` task.
- Webhooks older than 5 minutes are rejected (401, not saved).
  Webhook processing has a retry policy: unreadable events become invalid at once, failing events are retried with backoff and become stuck after 5 attempts.
  See `docs/decisions/`.
- High load work stays blocked until all features work and load targets are defined.
- Decided by the user in this session:
  - Git: one branch per category, named `feat/<category>`, created from `docs/initial-docs`.
    One commit per done task, and the handoff in its own last commit.
    The user merges.
  - End-to-end tests use Playwright, and `chrome-devtools-axi` is for the visual comparison.
    The viewport is 1366 x 768.
  - The scopes of the roles are conventions.
    The main chat checks `git diff --stat`, `git status` and the validator after each agent run.
  - A finding outside the task becomes its own `bug` or `chore` task.
    Red lint, type check, format check and tests are fixed inside the current task.
  - Every session removes the temporary files it made, see the Session Exit Checklist.
- The rounds of a task are counted along the whole chain of `fixes` links, and the third failed round blocks the task.
- `.claude/settings.json` has the new key `cleanupPeriodDays`, so that old agent sessions are kept long enough to export.
  Check that Claude Code accepts it.
