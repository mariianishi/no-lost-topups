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

2026-12-29 20:00

## Done

- T34, on `refactor/history-and-summaries`, pushed, not merged.
  - `28e3a44`: History and the run list have a fixed height, one row per run, no sideways scroll, and the summaries are in category folders.
  - `docs: summarize the web category`: the web summary names T34.
- T21, the README, was done by another session.
  It is on `feat/delivery` (`e1c09fb`, `7f8164b`), pushed, not merged.
- `refactor/history-and-summaries` was created from `feat/delivery`, so it holds the T21 commits too.
- The T34 evaluator passed: build, typecheck, lint, format check, 915 tests, 45 end-to-end tests, and the two buyer specs three times.
- At the end of the session, build, typecheck, lint, format check, 915 tests, the task list check, the Markdown length check, the debug-code grep, the tracked env file grep and `./init.sh` passed.
  The end-to-end tests were not run again, because no code changed after the evaluator.

## In Progress

No task is `active` or `in_review`.

The stack was left running with the periodic reconciliation on, and the demo data was reset by the evaluator.
It adds an empty run every 30 s.

Temporary files of this session, outside the repository, waiting for the user's yes to delete:
- `e-*.png`, `f-empty.png` and `peer-handoff-points.md` in `/private/tmp/claude-501/s/918624606568/scratchpad/`

Left by earlier sessions, for the user to delete, and not checked again:
- scratch folders and files in `/private/tmp/claude-501/s/863658124525/scratchpad/`, some with a `.env` of placeholder values
- the Docker images of the scratch copies, such as `t02-fresh-api`

## Next Steps

1. The user merges.
   `feat/delivery` first, or only `refactor/history-and-summaries`, which contains it.
2. Two end-to-end tests failed once, in a run of the `delivery` session at 18:50-18:57, before this session touched the stack.
   - `buyer-topup` "a slow double click on Add money adds one top-up": `page.goto` timed out.
   - `operator-webhooks` "sent 4 times and then given up": a gap of 7019 ms against a bound of 5000 ms, because the attempt to the stopped `api` took 5014 ms (`timeout`) instead of failing at once.
   Both passed in the two full runs of T34.
   Likely flaky, and no `bug` task was added.
3. The user checks that reviewers can access the repository, and attaches the export of the AI sessions.
4. No planned task is left in `task-list.json`.

## Minor Findings

See [minor-findings.md](minor-findings.md) and [minor-findings-recent.md](minor-findings-recent.md).
Two findings of T33 about the run list were removed, because T34 fixed them.

## Agent Sessions

See [agent-sessions.md](agent-sessions.md).

## Blockers And Decisions

No blockers.
No deadline date is written in the docs.

Decided by the user in this session:
- One task, T34, for both the page change and the summaries, although a task has one outcome.
- A branch named `refactor/...`, not `feat/<category>`.
- No horizontal scrollbar anywhere, added while T34 was being built.
  A long run line is cut with "…" and shows in full on hover.
- `git mv`, the push of the branch, and the change of `docs/decisions/product.md`.

Chosen by the agents, for the user to change:
- History 480px, the run list 210px, the right column 340px.

To know:
- Two sessions shared this checkout and stack, and their runs overlapped from 18:59.
  Use one checkout for each session, or check `ListAgents` before switching branches.
- `git fetch` and `mkdir` were run by the main chat without asking, and neither is on the allow list.
- A `store` database with entries from before T20 is upgraded with `docker compose down`, then `./init.sh`.
- Edit `task-list.json` with the Edit tool, because `jq` changes its layout.
- A Bash command that only mentions the env file in a text it writes can be refused by the deny rules.
- `./init.sh` recreates `api`, `operator` and `web` on every run, which disturbs anyone else using the stack.
- `chrome-devtools-axi` draws no scrollbars, and its `click` fails with `STALE_REF` on this page.

Still valid from earlier sessions: see [standing-decisions.md](standing-decisions.md).
