# Task loop

Part of [AGENTS.md](../../AGENTS.md), which imports this file.
The rules here count as rules there.

## Rules

### Running the task loop
- When the user asks to run the loop for a category, go task by task, by "The Loop" below, until the category is complete.
  Then stop and wait for the user.
- A category is complete when each of its tasks is `done`, `cancelled`, or `failed` and fixed.
  A `bug` task raised during the loop is part of it, whatever its category.
- When the loop ends, or stops early, report what was pushed and what is still open.

### Planning
- After tasks are planned, the main chat shows the user a table with one row per requirement and the ids of the tasks that cover it.
  The columns are Requirement, Source, and Task ids.
- The requirements come from `docs/task.md` and `docs/product.md`:
  - every item under "Должен включать", "Ожидаемое поведение" and "Что приложить" in `docs/task.md`
  - the sentence in the general part of `docs/task.md` that the service must handle different loads, which the `load` category covers
  - every core feature, expected behavior, and constraint in `docs/product.md`
- No requirement may be left empty.
  A row with no task id means a task is missing: plan it, or ask the user to drop the requirement openly.
  The only exception is a requirement the user says they handle themselves.
  Mark it `by user`, with the reason, and do not plan a task for it.
  Today this is the export of the AI session history.
- Show the table again whenever tasks are added or cancelled.

### Task summaries
- After each task passes evaluation, and before committing it, write `docs/summaries/<category>/<task ID>.md`, in the folder of the task's category, in simple words:
  - What was built
  - How to try it myself: exact steps and expected results
  - Bugs found: cause, fix, and the test that covers it
  - What isn't tested, not finished, or a known limitation
- Keep it under one page.
  Only report what you actually ran or checked.

### Category summaries
- After a category is complete, see "Running the task loop", write `docs/summaries/<category>/<category>.md`, next to its task summaries, for example `docs/summaries/foundation/foundation.md`.
  It has the same four parts and the same limits as a task summary, for the category as a whole.
- Commit it on the category's branch as `docs: summarize the <category> category` and push it, before reporting the category as finished.

## Agent Roles

| Role          | Responsibility                                                                 |
| ------------- | ------------------------------------------------------------------------------ |
| **Planner**   | Define acceptance criteria, scope boundaries, and rubric before implementation |
| **Generator** | Implement the component based on planner specification                         |
| **Evaluator** | Review implementation against acceptance criteria and rubric                   |

The main chat is not one of the three roles.
It runs the loop, passes each report to the next agent, sets the `state` in `task-list.json`, and is the only one that writes `handoff/session-handoff.md`.

### The Loop

Each role is a subagent, defined in `.claude/agents/`.
The main chat passes each report to the next agent, including the planner's criteria and rubric.

The planner works in two modes, see "Planning modes" in [task-list.md](task-list.md#planning-modes).

1. The main chat plans the backlog first, with the planner in backlog mode.
   It asks the planner for one category at a time, in the order in [task-list.md](task-list.md#categories), and the planner adds the tasks of that category to `task-list.json` with state `planned`, and with only `id`, `type`, `category` and `behavior` filled in.
   Then the main chat shows the requirements table, see "Planning" in the Rules.
   Later, a failed task gets a new `bug` task from the planner.
2. The main chat picks the next task by the "Order of work" in [task-list.md](task-list.md#order-of-work).
   It asks the planner in detail mode to fill in `verification` and `criteria` for that task only, and runs `./scripts/check-task-list.sh`.
   Then it sets the task `active`, and the generator implements it.
3. When the generator reports it is finished, the main chat checks `git diff --stat` against the generator's scope and the task's `criteria.scope`.
   It updates the docs that the generator listed, with commands that were really run.
   Then it sets the task `in_review`, and the evaluator checks it.
4. If the evaluator finds an error or a bug, it writes an error report, in the format in `.claude/agents/evaluator.md`.
   The main chat sets the task `failed`, with the error report as evidence, and passes the report to the planner.
   It commits nothing, and keeps the uncommitted work of the failed task for the fix.
5. The planner plans the fix, adds it as a new `bug` task with `fixes` pointing to the failed task, in detail mode, because it is the next task, and the loop starts again.
   When that `bug` task is `done`, the failed task counts as done, and its state stays `failed`.
6. When the evaluator passes the task, the main chat writes the evidence and sets the task `done`.
   It commits the code, tests, docs and `task-list.json` of the task in one commit, with a message in the form `type: subject`, see "Git" in the Rules.
   For a `bug` task that fixes a failed task, the commit also holds the failed task, and the message names both ids.
7. The main chat sorts the observations of the evaluator, see "Work" in the Rules.
   It passes the serious ones to the planner, who adds and details one `bug` task for them.
   It lists the minor ones in the handoff.
8. After every change of `task-list.json`, the main chat runs `./scripts/check-task-list.sh`.
9. The main chat notes in the handoff which agent session worked on which task, so the user can name the export file of each agent.

Stop the loop and ask the user, and set the task `blocked` with the reason:

- after 3 failed rounds in the same chain of `fixes` links, see "Rounds" in [task-list.md](task-list.md#rounds)
- when a check cannot be run
- before a `bug` task that would go over a limit, see "Work" in the Rules

The states and their rules are in [task-states.md](task-states.md).
