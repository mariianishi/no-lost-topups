# Task list

`task-list.json` is the only place where work is tracked.
It is a JSON array of entries.
The rules below are checked by `./scripts/check-task-list.sh`, see "Checking the file".

This file is split in three, so read all three:
- this file: categories, planning modes, order of work, findings, rounds, UI and delivery tasks
- [task-entry.md](task-entry.md): the fields of an entry
- [task-states.md](task-states.md): the states, their transitions, and who changes what

## Categories

Every task has one category.
The categories are in the order the work is done, except as "Deadline order" says, and a planned `bug` task runs first, see "Order of work".
A task may depend only on tasks in the same category with a lower id, or in an earlier category.

| #   | Category         | What belongs in it                                                                                                                       |
| --- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `foundation`     | See the list below the table. |
| 2   | `operator`       | The mock operator: create payment (idempotent by reference), get and list payments, webhook sending with signing and retries, the scenarios, test-only controls, its reset. |
| 3   | `api`            | The store API: top-ups with idempotency keys, the webhook receiver and its processing with the shared decision function, order payment with the test of the two $80 payments, paginated history. |
| 4   | `reconciliation` | The reconciliation run, which reuses the shared decision function, the periodic job and its switch, recovered marking.                    |
| 5   | `web`            | The one-page UI: balance, Add money, shop, history, reconciliation section, mock operator panel.                                         |
| 6   | `integration`    | Tests and checks that cross parts: the headline race check and the other race checks, recovery after a dropped webhook, isolation of two buyers, restart. |
| 7   | `load`           | The optimization phase. The load targets are defined in `docs/decisions/testing-and-delivery.md`. It starts when the required tasks before it in "Deadline order" are `done`. |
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
- the "Run and verify" doc, [run-and-verify.md](run-and-verify.md)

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
  4. The first other `planned` task in "Deadline order".
- A task is not started while a task in its `depends_on` is not done.
  If the next task is waiting on a `blocked` one, the main chat asks the user.

## Deadline order

The user set this order on 2026-12-28, in place of the category order:
T10, T11, T12, T13, T30, T31, T17, T19, T21, then the optional T20 and T18.
- T12 also covers, step by step, a late webhook for a top-up that reconciliation recovered.
- T21 writes the README before T20 and T18, and each of them updates it in its own change.
- If T19 meets every load target, the main chat asks the user to cancel T20.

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
When a task needs a doc change, such as "Run and verify" in [run-and-verify.md](run-and-verify.md), the generator lists it in its report.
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

A delivery task writes the README, after the required tasks, because it describes an app that runs.

- Write it only after the app runs, with commands that were really run.
  No README text is written before that.
- Keep it short: the fewest words that let a stranger run the project and understand the decisions.
- The README follows [readme-outline.md](readme-outline.md): start and environment variables, test data and reset, the main scenario, tests and the headline check, key decisions and limitations, assumptions, where to debug, and the handoff to the next engineer, written last.
- The README replaces the command lists in "Run and verify" in [run-and-verify.md](run-and-verify.md), which then links to it, so the commands live in one place.
- The evaluator follows the README from a clean state, see [verification.md](verification.md#readme-check-delivery-tasks).
- The export of the AI session history is done by the user by hand, and has no task.
  The handoff keeps a list of which agent session belonged to which task, so the user can say which export file belongs to which agent.
