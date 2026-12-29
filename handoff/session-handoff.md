# Session Handoff

## Overview

This file passes context from one session to the next.

## How To Write

The handoff is this file and the three files it links: [minor-findings.md](minor-findings.md), [agent-sessions.md](agent-sessions.md) and [standing-decisions.md](standing-decisions.md).
`minor-findings.md` links one more file, [minor-findings-recent.md](minor-findings-recent.md).
Read all of them at the start of a session, and update them at the end.
Write one section for each of the headings below.
In **Blockers And Decisions**, write down every important decision made during the session.
This is a priority.
Decisions of earlier sessions that are still valid go in `standing-decisions.md`.
In **Last Session**, write the date and time when the session ended, in this format:

`YYYY-MM-DD HH:MM`

In `agent-sessions.md`, add one line for each agent run: the task id, the role, and the session or agent id.
The user needs it to say which export file belongs to which agent.

## Last Session

2026-12-29 20:45

## Done

- The `delivery` loop: T21, the README.
  It reached `main` with T34 in PR 8 (`8386457`).
- On `fix/flaky-e2e`, from `main`: T35 cancelled, and the README now says the end-to-end tests end with `45 passed` (`e436d04`).
- At the user's request, the README got section 10, "What I would do differently", in the user's words.
  Its load table moved to `docs/load-results.md`, to stay within 150 lines.
- Before that last README change, build, typecheck, lint, format check, 915 tests, 45 end-to-end tests, the task list check, the Markdown length check, the debug-code grep, the tracked env file grep and `./init.sh` passed.

## In Progress

No task is `active` or `in_review`.

The stack was left running with the periodic reconciliation on.
The demo data was reset at the end, with the user's yes.

No temporary file of this session is left.
The unfinished changes of T35 were deleted with the user's yes.

Left by earlier sessions, for the user to delete, and not checked again:
- scratch folders and files in `/private/tmp/claude-501/s/863658124525/scratchpad/`, some with a `.env` of placeholder values
- the Docker images of the scratch copies, such as `t02-fresh-api`

## Next Steps

1. The user checks that reviewers can access the repository, and attaches the export of the AI sessions.
2. No planned task is left in `task-list.json`.

## Minor Findings

See [minor-findings.md](minor-findings.md) and [minor-findings-recent.md](minor-findings-recent.md).
The two flaky end-to-end tests are listed there.

## Agent Sessions

See [agent-sessions.md](agent-sessions.md).

## Blockers And Decisions

No blockers.
No deadline date is written in the docs.

Decided by the user in this session:
- Cancel T35, the fix of the two flaky tests, and finish.
  Do not plan it again without asking.
- Push `fix/flaky-e2e`, open a PR for it and merge it.

To know:
- At 20:24 the whole stack, Postgres included, was recreated during an end-to-end run, not by this session's commands.
  The run had 1 failure, and the next one passed 45 of 45.
- Two sessions shared this checkout and stack earlier in the day.
  Use one checkout for each session, or check `ListAgents` before switching branches.
- `git fetch`, `mv` and `rm` were run by the main chat without asking, and none is on the allow list.
  `mv` and `rm` took the files of the cancelled T35 out of `e2e/`.
- A `store` database with entries from before T20 is upgraded with `docker compose down`, then `./init.sh`.
- Edit `task-list.json` with the Edit tool, because `jq` changes its layout.
- A Bash command that only mentions the env file in a text it writes can be refused by the deny rules.
- `./init.sh` recreates `api`, `operator` and `web` on every run, which disturbs anyone else using the stack.
- `chrome-devtools-axi` draws no scrollbars, and its `click` fails with `STALE_REF` on this page.

Still valid from earlier sessions: see [standing-decisions.md](standing-decisions.md).
