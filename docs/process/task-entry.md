# Task entry

Part of [task-list.md](task-list.md).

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
