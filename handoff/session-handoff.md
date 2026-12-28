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

2026-12-28 19:25

## Done

- The `api` category is complete on `feat/api` and pushed, and not merged: T08, T09, T10 and T11 are `done`.
- T08 creates top-ups, `5a20af5`.
  T09 receives signed webhooks and credits once, `81619aa`.
  T10 pays orders from the balance, `bde8227`.
  T11 answers the history, `65f2389`.
- The category summary is `docs/summaries/api.md`, `dd5f8d8`.
- Chores the user asked for, between T08 and T09: tests moved to `__tests__`, a new Prettier config, `test-support/`, one config object per app, types at the bottom, `/* sql */` comments, one folder per endpoint topic, and shared payment field schemas.
  The conventions are in `docs/decisions/stack-and-tooling.md`.
- The remaining tasks were reordered for the deadline, see "Deadline order" in `docs/process/task-list.md`.
  T14, T15 and T16 are `cancelled`, replaced by T30 and T31.
- On `dd5f8d8` these passed: build, typecheck, lint, format check, 736 tests, 14 end-to-end tests, the task list check, the Markdown length check, the debug-code grep and the tracked `.env` check.
  `./init.sh` ended with `Ready`.
- No `bug` task was added.

## In Progress

No task is `active` or `in_review`.

The stack of this project was left running, and the demo data is reset.
Temporary files are left in `/private/tmp/claude-501/s/709146424060/scratchpad/`, because `rm` is not on the allow list: lists of test names and `t08-build.log`.

Left outside the repository by an earlier session, for the user to delete, and not checked again:
- scratch folders and files in `/private/tmp/claude-501/s/863658124525/scratchpad/`, some with a `.env` of placeholder values
- the Docker images of the scratch copies, such as `t02-fresh-api`

## Next Steps

1. The user merges `feat/api`, or says to.
2. Run the loop for `reconciliation`, T12 then T13, on `feat/reconciliation`, when the user asks.
   Create it from `main` after the merge, because it needs the `api` code.
3. Read "From T05 and T29", "From T07" and "From T08" in [minor-findings.md](minor-findings.md) before T12 is detailed.
   T12 has to add the reconciliation test for a top-up left `pending` by a 503.
4. Before T30 is detailed, decide how the page gets the shop items and prices: no endpoint or task gives them.
   The main chat suggested a small `GET /catalog` in T30.
5. Read the planner's note below before T30 and T31 are detailed.

The behaviors of T30 and T31 are short, and `docs/product.md` still requires what they no longer name: the $50 example, "Adding...", one top-up on a double click, the header balance, "Paying..." and newest first.
The planner judged T30 large for one round.
T31 needs the delayed and failed scenarios and a browser path to the operator.

## Minor Findings

See [minor-findings.md](minor-findings.md).

## Agent Sessions

See [agent-sessions.md](agent-sessions.md).

## Blockers And Decisions

No blockers.
No deadline date is written in the docs.

Decided by the user in this session:
- The API choices of T08 to T11 are recorded in `docs/decisions/api.md`.
- The deadline order, and one active task.
- After end-to-end runs, `pnpm run db:reset` was approved for the `api` loop only, with an exception to the test database rule.
  `evaluator-approved.txt` is back to its header.
- `git mv` is fine for moving files.

To know:
- Agents ran commands outside the allow list without asking: a T08 generator used `sleep` and `echo`, a T09 generator used `sed`, `awk`, `cut`, `printf` and `cat >>`, and the main chat used `git mv` and `sed` in the test folder move.
- `appendLedgerEntry` needs the caller to roll back on an error, which matters for T12.

Still valid from earlier sessions: see [standing-decisions.md](standing-decisions.md).
