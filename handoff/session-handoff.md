# Session Handoff

## Overview

This file passes context from one session to the next.

## How To Write

The handoff is this file and the three files it links: [minor-findings.md](minor-findings.md), [agent-sessions.md](agent-sessions.md) and [standing-decisions.md](standing-decisions.md).
Read all four at the start of a session, and update them at the end.
Write one section for each of the headings below.
In **Blockers And Decisions**, write down every important decision made during the session.
This is a priority.
Decisions of earlier sessions that are still valid go in `standing-decisions.md`.
In **Last Session**, write the date and time when the session ended, in this format:

`YYYY-MM-DD HH:MM`

In `agent-sessions.md`, add one line for each agent run: the task id, the role, and the session or agent id.
The user needs it to say which export file belongs to which agent.

## Last Session

2026-12-29 13:54

## Done

- The `web` category is merged into `main` by pull request 5.
- The `integration` category is complete and merged into `main` by pull request 6.
  The main chat merged it because the user asked for it: https://github.com/mariianishi/no-lost-topups/pull/6
  - `bde736b`: T17, the headline race check and the three other race checks.
  - `61cca6b`: T18, the check that two buyers stay separate.
  - `3722c29`: the category summary, `docs/summaries/integration.md`.
- No `bug` task was added, and no product code changed.
- On `3722c29` these passed: build, typecheck, lint, format check, 890 tests, 41 end-to-end tests, the task list check, the Markdown length check and the debug-code grep.
  `./init.sh` ended with `Ready`.

## In Progress

No task is `active` or `in_review`.

The stack was left running with the periodic reconciliation on, and the demo data was reset.
It adds an empty run every 30 s.

No temporary file of this session is left.

Left outside the repository by an earlier session, for the user to delete, and not checked again:
- scratch folders and files in `/private/tmp/claude-501/s/863658124525/scratchpad/`, some with a `.env` of placeholder values
- the Docker images of the scratch copies, such as `t02-fresh-api`

## Next Steps

1. By "Deadline order", the next tasks are T19 and T21, then the optional T20.
   T19 goes on `feat/load`, created from `main`.
2. Read "From T31" and "From T33" in [minor-findings.md](minor-findings.md) before T19 and T21 are detailed.
3. T21 writes the README, and shows `pnpm test headline-race` as the one command of the headline check.
   It says that a broken safeguard shows as a failed test and not as a count above 0, see `docs/summaries/T17.md`.

## Minor Findings

See [minor-findings.md](minor-findings.md).

## Agent Sessions

See [agent-sessions.md](agent-sessions.md).

## Blockers And Decisions

No blockers.
No deadline date is written in the docs.

Decided by the user in this session:
- The choices of T17 and T18 are recorded in `docs/decisions/testing-and-delivery.md`.
- T18, optional by "Deadline order", was built now, before T19 and T21.
- For the `integration` loop only: pushing `feat/integration` after each passed task and summary, and `pnpm run db:reset` after the main chat's own end-to-end runs.

The `pnpm test` failures of T30 did not show in this session's full runs.

To know:
- Commands outside the allow list ran without asking.
  The T17 generator used `sed -n`, `tee`, and `rm` on its own scratch files.
  The main chat used `sed` for a doc line and a handoff line.
- `jq` puts each array item of `task-list.json` on its own line, so edit that file with the Edit tool.
  The main chat did it once and put the lines back before any commit.
- A Bash command that only mentions the env file in a text it writes can be refused by the deny rules.
  Write such text with the Write or Edit tool.
- `./init.sh` recreates `api`, `operator` and `web` on every run, which disturbs anyone else using the stack.

Still valid from earlier sessions: see [standing-decisions.md](standing-decisions.md).
