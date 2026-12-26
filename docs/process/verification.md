# Verification

This is the definition of done.
A task is `done` only when it passes every stage that applies, in order.
Do not skip a stage, and do not report a stage as passed without running it.
The evaluator runs the stages, see `.claude/agents/evaluator.md`.

## Not applicable stages
A stage is `n/a` only when the checks it runs do not exist yet.
This happens in the first tasks, for example before there is a type check, a test runner, or a Docker Compose stack.
- The task that creates a check must run it, so a check is never `n/a` after the task that adds it.
- A check that exists but fails is a fail, not `n/a`.
- A stage that can run must run, even if it is slow or inconvenient.
- The evaluator reports `n/a` with the reason, and the main chat copies it into `evidence`.
- At least one stage must run.
  If all three would be `n/a`, stop and ask the user.

## Stage 1: Static checks
- Type check, lint, and format check pass with zero errors and zero warnings.
- The build succeeds.
- `./scripts/check-task-list.sh` passes.

## Stage 2: Automated tests
- The tests for this task pass, and the whole test suite passes.
- New behavior has a test, and a bug fix has a test that failed before the fix.
- A failing or flaky test is fixed, even if another change caused it.

## Stage 3: End-to-end check
- Start the real stack with Docker Compose and run the task's `verification` against it.
- For UI work, run the task's Playwright test, see `docs/decisions/stack-and-tooling.md`.
- For UI work, also drive the page by hand the way a buyer would, with `chrome-devtools-axi` on `localhost`, and compare it with `docs/design/laptop-dark.png`:
  - Set the viewport with `chrome-devtools-axi resize 1366 768`, because the screenshot is 2732 x 1536 at a scale of 2.
  - Take the screenshots in the scratchpad directory, and not in the repository.
- Look for anything off in the UI, even outside the task.
  A finding outside the task is an observation, see "Findings outside the task" in [task-list.md](task-list.md).
- Check the balance and history for the buyer afterwards, so no money moved twice or went missing.

## README check (delivery tasks)
For a task in the `delivery` category, stage 3 is the README check.
- Start from a clean state: `docker compose down -v`, no `.env` file, and no leftover data.
- Follow the README from the top, step by step, and type exactly what it says.
- Every command works and gives the output the README claims.
- The main scenario can be completed as written.
- The tests and the headline check run as written.
- The reset steps give a clean state again.
- Report each step that fails, is missing, or is unclear, as an error.

## Result
- Every applicable stage passes:
  - The evaluator reports the command and the key output of each stage, and `n/a` with the reason for a stage that did not apply.
  - The main chat writes them into `evidence` and sets `state` to `done`.
- Any stage fails:
  - The evaluator reports an error report, in the format in `.claude/agents/evaluator.md`.
  - The main chat sets `state` to `failed`, see [task-list.md](task-list.md).
- The observations of a passed or failed task are sorted, see "Findings outside the task" in [task-list.md](task-list.md#findings-outside-the-task).
