# Task list

`task-list.json` is the only place where work is tracked.
It is a JSON array of entries.
The rules below are checked by `./scripts/check-task-list.sh`, see "Checking the file".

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
  "depends_on": ["T01", "T02"],
  "state": "planned",
  "evidence": ""
}
```

This is a detailed entry.
A backlog entry, written before the task is detailed, has `"verification": ""` and `"criteria": {}`, and no `depends_on`, see "Planning modes":

```json
{
  "id": "T03",
  "type": "feature",
  "category": "api",
  "behavior": "POST /cart/items with {product_id, quantity} returns 201",
  "verification": "",
  "criteria": {},
  "state": "planned",
  "evidence": ""
}
```

A `bug` task that fixes a `failed` task has one more field, `fixes`, with the id of the failed task, for example `"fixes": "T03"`.

- `id`: `T` and a number, never reused.
- `type`: `feature`, `bug`, `test`, or `chore`.
- `category`: one of the categories below.
  It decides the order of the work.
- `behavior`: one observable outcome, written so a person can check it.
  The one exception is a `bug` task for serious findings, which may name several outcomes.
- `verification`: the exact commands or steps that prove the behavior, see [verification.md](verification.md).
  Empty in a backlog entry.
- `criteria`: written by the planner in detail mode, and read by the generator and the evaluator.
  `{}` in a backlog entry.
  - `acceptance`: what must be true for the task to count as done.
    Each item can be checked.
    At most 5 items.
  - `scope`: what the task may touch, and what it must not touch.
  - `rubric`: what the evaluator judges beyond the acceptance items, such as the rules and the invariants that apply.
  - None of the three lists is empty in a detailed entry.
- `depends_on`: optional, written in detail mode.
  The ids of tasks that must be done before this one starts.
  The planner lists every real dependency, and may omit the field when a task depends on nothing.
  A `failed` task that is fixed counts as done, see "A failed task that is fixed".
- `fixes`: only on a `bug` task that fixes a failed task.
  The id of that failed task.
- `state`: one of the states below.
- `evidence`: empty while the task is `planned`, `active` or `in_review`.
  In the other states it holds what the state needs, see the table.
  Evidence holds the command and the key output, never a secret.

## Categories

Every task has one category.
The categories are in the order the work is done, except that a planned `bug` task runs first, see "Order of work".
A task may depend only on tasks in the same category with a lower id, or in an earlier category.

| #   | Category         | What belongs in it                                                                                                                       |
| --- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `foundation`     | See the list below the table. |
| 2   | `operator`       | The mock operator: create payment (idempotent by reference), get and list payments, webhook sending with signing and retries, the scenarios, test-only controls, its reset. |
| 3   | `api`            | The store API: top-ups with idempotency keys, the webhook receiver and its processing with the shared decision function, order payment with the test of the two $80 payments, paginated history. |
| 4   | `reconciliation` | The reconciliation run, which reuses the shared decision function, the periodic job and its switch, recovered marking.                    |
| 5   | `web`            | The one-page UI: balance, Add money, shop, history, reconciliation section, mock operator panel.                                         |
| 6   | `integration`    | Tests and checks that cross parts: the headline race check and the other race checks, recovery after a dropped webhook, isolation of two buyers, restart. |
| 7   | `load`           | The optimization phase. The load targets are defined in `docs/decisions/testing-and-delivery.md`. It starts only when all categories before it are `done`. |
| 8   | `delivery`       | The README for reviewers and the next engineer, the headline check made runnable, and the handoff to the next engineer. See "Delivery tasks". |

`foundation` holds:
- the monorepo and workspaces, with `packageManager` and `engines` pinning the Node and pnpm versions
- `.gitignore` and `.env.example`
- Docker Compose, and how migrations and seed data run when the stack starts
- the read-only database role `agent_readonly`, with a test that an INSERT with it fails
- one fixed test database, whose name ends with `_test`, and a guard that refuses to run tests against a database that is not a test database, see `docs/decisions/testing-and-delivery.md`
- the documented reset command for the demo data
- the shared winston logger with redaction
- lint, type check, format check and test setup, with ESLint rules `no-console`, `no-debugger` and `no-warning-comments`
- the Playwright setup for end-to-end tests, see `docs/decisions/stack-and-tooling.md`
- shared types and schemas
- the database schema and migrations, and seed data
- the ledger module with `getBalance` and `appendLedgerEntry`
- the "Run and verify" section of `AGENTS.md`

Rules for categories:
- Use only these categories.
  A new category needs the user's approval, and is added to this table in the same change.
- A cross-cutting test that belongs to one part goes in that part's category.
  `integration` is for tests that need several parts running together.

## Planning modes

The planner works in one of two modes, and the main chat names the mode in its request.

- Backlog mode plans the whole backlog, one category at a time.
  - The planner writes only `id`, `type`, `category` and `behavior`, with `state` `planned`, `"verification": ""`, `"criteria": {}` and empty `evidence`.
  - Each `behavior` is one sentence of at most 30 words, with one observable outcome, and no criteria, edge cases, paths or config values.
- Detail mode details one task, just before it becomes `active`.
  - The planner fills in `verification`, `criteria` and, if needed, `depends_on`, for that task only.
  - `criteria.acceptance` has at most 5 items.
  - The other fields of the entry do not change.
  - A `bug` task, for a `failed` task or for serious findings, is added and detailed in one run, because it runs before the other planned tasks.
- A task is never set `active` while its `verification` or `criteria` is empty.

## Order of work

- The main chat asks the planner in backlog mode for the tasks one category at a time, in the order of the table, until every category has its tasks.
  Inside a category the planner adds the tasks in the order they must be built, so the ids follow that order.
- Before the main chat sets the next task `active`, it asks the planner in detail mode to detail that task.
- The next task is picked in this order:
  1. A task that is `active` or `in_review`.
  2. A `planned` `bug` task that fixes a `failed` task, the lowest id first.
  3. Any other `planned` `bug` task, whatever its category, the lowest id first.
  4. The first other `planned` task by category order, then by id.
- A task is not started while a task in its `depends_on` is not done.
  If the next task is waiting on a `blocked` one, the main chat asks the user.

## Findings outside the task

The evaluator lists problems that are not part of the task under "Observations" in its report.
- A finding that is not about the task does not fail the task.
- The main chat sorts each finding as serious or minor, and the limit of new `bug` tasks applies, see "Work" in the Rules in [AGENTS.md](../../AGENTS.md#work).
  A money rule is one about money in "Constraints" in [product.md](../product.md), or in "Key invariants" in [architecture.md](../architecture.md).
- The serious findings of one report become one `bug` task, without `fixes`.
  The planner adds and details it in one run, in the category of the earliest finding.
- A minor finding gets no task.
  The main chat lists it in the handoff under **Minor Findings**.
  It carries the list over each time it rewrites the handoff, until the finding is fixed or the user drops it.
- The exception is lint, type check, format check or tests that are red.
  The exit checklist needs them green, so the generator fixes them inside the current task, and names the fix in its report.
- The generator never fixes a finding outside the scope of its task on its own.

## Rounds

A round is one run of the generator followed by one run of the evaluator.
The rounds of a task are counted along its whole chain of `fixes` links, so a `bug` task that fixes a `failed` task continues the count of the failed task.
After the third failed round in a chain, the main chat sets the latest task `blocked` and asks the user.

## Foundation tasks and docs

The generator does not edit Markdown files.
When a task needs a doc change, such as "Run and verify" in `AGENTS.md`, the generator lists it in its report.
The main chat writes it with commands that were really run, and only then starts the evaluator.

## Checking the file

`./scripts/check-task-list.sh` checks `task-list.json`.
It checks the fields, the categories, the states and their evidence, that at most one task is `active` or `in_review`, that `fixes` and `depends_on` point to real tasks, and that a started task has its dependencies done.
It checks that a task that is not `planned` has its `verification` and `criteria` filled in, unless it was `cancelled` before it was detailed, that `criteria.acceptance` has at most 5 items, and that `behavior` has at most 30 words.
It also compares the file with the last commit: an old entry is never deleted, only `state` and `evidence` may change, and the new state must be reachable from the old one by a chain of allowed transitions.
Commits happen only when a task passes, so a task may move several steps between two commits, for example from `planned` to `done`.
A `done`, `failed` or `cancelled` task never changes state again.
The one exception is detail mode: a `planned` entry with an empty `verification` and `criteria` may get them filled in once, together with `depends_on`.
The main chat runs it after every change of the file, and the planner's work is checked with it before the loop goes on.

## UI tasks

A UI task is any task where a user sees or does something in the page.
Most of them are in the `web` category.

- Its acceptance criteria include an end-to-end test that drives the page in a browser as the buyer, with real values.
- The test is a Playwright test, see `docs/decisions/stack-and-tooling.md`.
- The test covers the states in `docs/product.md`, such as the button text "Adding..." or "Paying...", the disabled controls, and the error case.
- The page is compared with `docs/design/laptop-dark.png`, see [verification.md](verification.md#stage-3-end-to-end-check).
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
  The handoff keeps a list of which agent session belonged to which task, so the user can say which export file belongs to which agent.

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
