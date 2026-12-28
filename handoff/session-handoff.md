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

2026-12-28 20:42

## Done

- The `api` category is merged into `main` by pull request 3: T08 to T11 are `done`.
  The main chat merged it because the user asked for it: https://github.com/mariianishi/no-lost-topups/pull/3
  The rule that the user merges still holds.
- The `reconciliation` category is complete on `feat/reconciliation` and pushed, and not merged: T12 and T13 are `done`.
  T12 is the run by request, `7fb2cca`.
  T13 is the periodic job and its switch, `313212e`.
- The category summary is `docs/summaries/reconciliation.md`, `fb8d5a6`.
- On `fb8d5a6` these passed: build, typecheck, lint, format check, 783 tests, 16 end-to-end tests, the task list check, the Markdown length check, the debug-code grep and the tracked `.env` check.
  `./init.sh` ended with `Ready`.
- No `bug` task was added.

## In Progress

No task is `active` or `in_review`.

The stack of this project was left running with the periodic reconciliation on, and the demo data was reset.
It adds an empty run every 30 s.
One temporary folder is left, `/private/tmp/claude-501/s/709146424060/scratchpad/pw/`, the output of a test that the T13 generator ran to see it fail.
Deleting it needs the user's approval.

Left outside the repository by an earlier session, for the user to delete, and not checked again:
- scratch folders and files in `/private/tmp/claude-501/s/863658124525/scratchpad/`, some with a `.env` of placeholder values
- the Docker images of the scratch copies, such as `t02-fresh-api`

## Next Steps

1. The user merges `feat/reconciliation`, or says to.
2. Run the loop for `web`, T30 then T31, on `feat/web` created from `main` after the merge, when the user asks.
3. Before T30 is detailed, decide how the page gets the shop items and prices: no endpoint or task gives them.
   The main chat suggested a small `GET /catalog` in T30.
4. Read the planner's note below and "From T08" and "From T13" in [minor-findings.md](minor-findings.md) before T30 and T31 are detailed.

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
- The API choices of T08 to T11 are recorded in `docs/decisions/api.md`, and the reconciliation choices of T12 and T13 in `docs/decisions/operator-and-reconciliation.md`.
- The deadline order, and one active task.
- Guardrail 1 in `docs/architecture.md` now forbids operator calls under a row or transaction lock, so the advisory lock of a run is allowed.
- For the `api` and `reconciliation` loops only: `pnpm run db:reset` after end-to-end runs, and pushing the branch after each passed task.
  `evaluator-approved.txt` is back to its header.
- `git mv` is fine for moving files.

To know:
- Agents ran commands outside the allow list without asking: a T08 generator used `sleep` and `echo`, a T09 generator used `sed`, `awk`, `cut`, `printf` and `cat >>`, and the main chat used `git mv` and `sed`, the latter also once on `run-and-verify.md` in T12.
  The T13 evaluator sent the output of `./init.sh` to `/dev/null`, though it was asked not to redirect.
- `appendLedgerEntry` needs the caller to roll back on an error.

Still valid from earlier sessions: see [standing-decisions.md](standing-decisions.md).
