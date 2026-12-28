# Task states

Part of [task-list.md](task-list.md).

## States

| State       | Meaning                                                              | Evidence                                                        |
| ----------- | -------------------------------------------------------------------- | --------------------------------------------------------------- |
| `planned`   | The planner added it. Nobody started work.                           | Empty.                                                          |
| `active`    | The generator is implementing it, or fixing it after a block.        | Empty.                                                          |
| `in_review` | The generator reported it finished. The evaluator is checking it.    | Empty.                                                          |
| `blocked`   | Work cannot go on until something outside the loop is resolved.      | The reason, and what is needed to unblock it.                   |
| `failed`    | The evaluator failed it. A new `bug` task was planned for the fix.   | The error report, with the three points.                        |
| `done`      | It passed every stage that applies in [verification.md](verification.md). | The command and the key output of each stage, and `n/a` with the reason for a stage that did not apply. |
| `cancelled` | It is no longer wanted, or another task replaced it.                 | The reason, and the replacing task id if there is one.          |

## When each state is used

- `planned`
  - The planner adds a new entry, or a `bug` entry for a fix after an error report.
- `active`
  - The main chat starts the generator on a `planned` task.
  - A `blocked` task goes back to `active` once the blocker is resolved.
- `in_review`
  - The generator's report says the work is finished, and the main chat starts the evaluator.
- `blocked`
  - The docs and the request disagree.
  - A check cannot be run, for example the stack does not start.
  - There was a third failed round in a chain, see "Rounds".
  - The task needs a decision from the user.
  - Always write the reason in `evidence`.
- `failed`
  - The evaluator found an error in any stage.
  - The main chat copies the error report into `evidence`, and asks the planner for a `bug` task.
  - A `failed` task is never reopened, and its `state` never changes.
  - It counts as done once it is fixed, see "A failed task that is fixed" below.
- `done`
  - The evaluator passed every stage that applies.
  - The main chat writes the evidence of each stage.
- `cancelled`
  - The user drops the task, or it is replaced.
  - Entries are never deleted, so a dropped task is `cancelled`.

## Transitions

| From        | To                                       |
| ----------- | ---------------------------------------- |
| `planned`   | `active`, `blocked`, `cancelled`         |
| `active`    | `in_review`, `blocked`, `cancelled`      |
| `in_review` | `done`, `failed`, `blocked`              |
| `blocked`   | `active`, `cancelled`                    |
| `done`      | none                                     |
| `failed`    | none                                     |
| `cancelled` | none                                     |

## A failed task that is fixed

A `failed` task counts as done when a `bug` task whose `fixes` points to it is `done`.
- Its `state` stays `failed`, and nobody edits the entry.
- If that `bug` task fails too, a new `bug` task fixes it, and the chain of `fixes` links is followed.
  The first failed task counts as done when the last task of the chain is `done`.
- It counts as done everywhere a rule asks for a done task:
  - a task that depends on it may start
  - the requirements table counts the requirement as covered
  - a category that waits for earlier categories to be done may start
- The `bug` task must include the `behavior` of the failed task in its `criteria.acceptance`, and the failed task's `verification` must pass.
  Without this, "counts as done" would not be true.

## Who changes what

- The planner adds entries, always as `planned` with empty `evidence`.
  In detail mode it also fills in `verification`, `criteria` and `depends_on` of one `planned` entry whose `verification` and `criteria` are empty.
  It never deletes an entry, and never changes anything else.
- The main chat changes `state` and `evidence`, and nothing else in an entry.
  It never changes a `failed` task to `done`.
- The generator and the evaluator do not edit the file.
  They report, and the main chat writes.
- Only one task is `active` or `in_review` at a time.
  `blocked` tasks do not count.
- Pick the next task as described in "Order of work".
