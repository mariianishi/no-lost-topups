# Task list

`task-list.json` is the only place where work is tracked.
It is a JSON array of entries.

## Entry

```json
{
  "id": "T03",
  "type": "feature",
  "category": "api",
  "behavior": "POST /cart/items with {product_id, quantity} returns 201",
  "verification": "curl -X POST http://localhost:3000/api/cart/items -H 'Content-Type: application/json' -d '{\"product_id\":1,\"quantity\":2}' | jq .status == 201",
  "criteria": {
    "acceptance": ["the same Idempotency-Key returns the same item", "a quantity of 0 is rejected with 400"],
    "scope": ["apps/api only", "no change to the checkout code"],
    "rubric": ["money is integer cents", "the unit tests cover both acceptance cases"]
  },
  "state": "planned",
  "evidence": ""
}
```

A `bug` task that fixes a `failed` task has one more field, `fixes`, with the id of the failed task, for example `"fixes": "T03"`.

- `id`: `T` and a number, never reused.
- `type`: `feature`, `bug`, `test`, or `chore`.
- `category`: one of the categories below. It decides the order of the work.
- `behavior`: one observable outcome, written so a person can check it.
- `verification`: the exact commands or steps that prove the behavior, see [verification.md](verification.md).
- `criteria`: written by the planner, and read by the generator and the evaluator.
  - `acceptance`: what must be true for the task to count as done. Each item can be checked.
  - `scope`: what the task may touch, and what it must not touch.
  - `rubric`: what the evaluator judges beyond the acceptance items, such as the rules and the invariants that apply.
  - None of the three lists is empty.
- `fixes`: only on a `bug` task that fixes a failed task. The id of that failed task.
- `state`: one of the states below.
- `evidence`: empty while the task is `planned`, `active` or `in_review`.
  In the other states it holds what the state needs, see the table.

## Categories

Every task has one category.
The categories are in the order the work is done, and a task may depend only on tasks in the same category with a lower id, or in an earlier category.

| #   | Category         | What belongs in it                                                                                                                       |
| --- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `foundation`     | Monorepo and workspaces, `.gitignore` and `.env.example`, Docker Compose, the read-only database role `agent_readonly`, the shared winston logger with redaction, lint, type check and test setup, shared types and schemas, database schema and migrations, seed data, the ledger module with `getBalance` and `appendLedgerEntry`, the "Run and verify" section of `AGENTS.md`. |
| 2   | `operator`       | The mock operator: create payment (idempotent by reference), get and list payments, webhook sending with signing and retries, the scenarios. |
| 3   | `api`            | The store API: top-ups with idempotency keys, the webhook receiver and its processing, order payment, paginated history.                  |
| 4   | `reconciliation` | The shared decision function, the reconciliation run, the periodic job and its switch, recovered marking.                                 |
| 5   | `web`            | The one-page UI: balance, Add money, shop, history, reconciliation section, mock operator panel.                                         |
| 6   | `integration`    | Tests and checks that cross parts: recovery after a dropped webhook, the two $80 payments, isolation of two buyers, restart.              |
| 7   | `load`           | The optimization phase. It starts only when all categories before it are `done` and the load targets are defined.                        |
| 8   | `delivery`       | The README for reviewers and the next engineer, the headline check made runnable, and the handoff to the next engineer. See "Delivery tasks". |

- Use only these categories.
  A new category needs the user's approval, and is added to this table in the same change.
- A cross-cutting test that belongs to one part goes in that part's category, and `integration` is for tests that need several parts running together.

## Order of work

- The main chat asks the planner for the tasks one category at a time, in the order of the table, until every category has its tasks.
  Inside a category the planner adds the tasks in the order they must be built, so the ids follow that order.
- The next task is picked in this order:
  1. A task that is `active` or `in_review`.
  2. A `bug` task that was planned to fix a `failed` task, the lowest id first.
  3. The first `planned` task by category order, then by id.
- A task is not started while a task it depends on is not `done`.
  If the next task is waiting on a `blocked` one, the main chat asks the user.

## UI tasks

A UI task is any task where a user sees or does something in the page.
Most of them are in the `web` category.

- Its acceptance criteria include an end-to-end test that drives the page in a browser as the buyer, with real values.
- The test covers the states in `docs/product.md`, such as the button text "Adding..." or "Paying...", the disabled controls, and the error case.
- The page is compared with `docs/design/laptop-dark.png`.
- A unit test of a component does not replace the end-to-end test.

## Delivery tasks

A delivery task writes the README, and it comes last, because it describes an app that runs.

- Write it only after the app runs, with commands that were really run.
  No README text is written before that.
- Keep it short: the fewest words that let a stranger run the project and understand the decisions.
- The README follows [readme-outline.md](readme-outline.md): start and environment variables, test data and reset, the main scenario, tests and the headline check, key decisions and limitations, assumptions, where to debug, and the handoff to the next engineer, written last.
- The README replaces the command lists in "Run and verify" in `AGENTS.md`, which then links to it, so the commands live in one place.
- The evaluator follows the README from a clean state, see [verification.md](verification.md#readme-check-delivery-tasks).
- The export of the AI session history is done by the user by hand, and has no task.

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
  - There was a third failed round on the same task.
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

- The planner only adds entries, always as `planned` with empty `evidence`, and with `criteria` filled in.
  It never deletes or changes an entry.
- The main chat changes `state` and `evidence`, and nothing else in an entry.
  It never changes a `failed` task to `done`.
- The generator and the evaluator do not edit the file.
  They report, and the main chat writes.
- Only one task is `active` or `in_review` at a time.
  `blocked` tasks do not count.
- Pick the next task as described in "Order of work".
