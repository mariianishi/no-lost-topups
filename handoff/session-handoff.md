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

## Last Session

2026-12-24 16:00

## Done

- Wrote the product, architecture, decisions and UI design docs.
- Added `AGENTS.md`, `task-list.json`, `handoff/session-handoff.md` and `permissions.md`.
- Added the harness: `.claude/settings.json`, the planner, generator and evaluator agents in `.claude/agents/`, and `init.sh`.
- Left `task-list.json` empty on purpose, tasks will be written later.

## In Progress

Nothing. No code exists yet.

## Next Steps

1. Plan the backlog: ask the planner for one category at a time, in the order in `docs/process/task-list.md`, until every category has its tasks.
2. Start with scaffolding, the schema and the ledger module, because everything else depends on them.
3. When the project is scaffolded, fill in "Run and verify" in `AGENTS.md`, with commands that were really run.

## Blockers And Decisions

- Definition of done has three stages, written in `docs/process/verification.md`. Evidence of each stage goes in `task-list.json`.
- Task states are `planned`, `active`, `in_review`, `blocked`, `failed`, `done`, `cancelled`, see `docs/process/task-list.md`.
- `AGENTS.md` "Rules" is the single source of truth for rules. Other files point to it.
- Error handling for the evaluator lives in `.claude/agents/evaluator.md`.
- `task-list.json` is the only place where tasks are tracked.
- Commands that agents may run are listed in `permissions.md`, and anything else needs asking. `.claude/settings.json` applies the same lists, so keep them in sync.
- The instructions live in `AGENTS.md`. `CLAUDE.md` only imports it with `@AGENTS.md`, because Claude Code reads `CLAUDE.md`.
- Every task has a `category`: foundation, operator, api, reconciliation, web, integration, load, delivery, in that order. The main chat plans the whole backlog category by category, then runs tasks in that order. A `bug` task for a failed task goes first.
- A session can finish only when the Session Exit Checklist in `AGENTS.md` is fully checked.
- There is no separate progress file. The state of the work is in `task-list.json`, and the context for the next session is in this handoff.
- The handoff lives in `handoff/`. Only the main chat writes it, and the other agents read it for context. It is one file that is rewritten each session, and the history of earlier versions is in git.
- The README is written only by a `delivery` task, after the app runs. The export of AI session history is done by the user by hand, so it has no task.
- The headline check is a race between a late webhook and reconciliation on the same top-up, see `docs/decisions/testing-and-delivery.md`.
- The requirements table must have a task id in every row, except a requirement marked `by user`.
- The README outline is approved and saved in `docs/process/readme-outline.md`. The README itself is written only by the `delivery` task.
- The load targets are accepted, with a webhook burst of 200 per second, see `docs/decisions/testing-and-delivery.md`.
- Three more race checks are part of the suite: duplicate webhook, button versus timer, stale failed webhook versus reconciliation.
- Security: the real env file is never committed, `.gitignore` excludes it, and only `.env.example` with placeholders is committed. The rules are in `AGENTS.md` "Security", and `settings.json` denies reading the real env file.
- Logging uses winston as JSON lines, with secrets and signatures redacted by the logger. Agents have read-only database access (`agent_readonly`) and fix data only through a `bug` task.
- Webhooks older than 5 minutes are rejected (401, not saved). Webhook processing has a retry policy: unreadable events become invalid at once, failing events are retried with backoff and become stuck after 5 attempts. See `docs/decisions/`.
- High load work stays blocked until all features work and load targets are defined.
