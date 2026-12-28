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

See [minor-findings.md](minor-findings.md).

## Agent Sessions

See [agent-sessions.md](agent-sessions.md).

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

Still valid from earlier sessions: see [standing-decisions.md](standing-decisions.md).
