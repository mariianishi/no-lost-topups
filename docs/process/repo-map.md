# Docs and harness

Part of [AGENTS.md](../../AGENTS.md), which imports this file.

## Docs
- `README.md`: how to run, try and test the project, its decisions and limitations, and what to check when it fails.
- `docs/task.md`: the original assignment, in Russian.
  It is the source of the requirements.
  `docs/product.md` is our interpretation of it.
- `docs/product.md`: what the product does, statuses, constraints, scope.
- `docs/architecture.md`: parts, stack, repository layout, flows, data model, invariants, load guardrails.
- `docs/testing.md`: the tests that the design calls for.
- `docs/load-results.md`: the measured load numbers that the README links.
- `docs/decisions/README.md`: index of decisions, one file per category.
  Read only the category you need.
- `docs/design/README.md`: UI design reference and its differences from product.md.
- `docs/process/task-list.md`: the rules of `task-list.json`, with `task-entry.md` for its entries and `task-states.md` for its states.
- `docs/process/verification.md`: the definition of done, in three stages.
- `docs/process/readme-outline.md`: the approved outline of the README, for the `delivery` task.

## Harness
- `.claude/settings.json`: permissions (allow, ask, deny).
- `.claude/agents/`: the planner, generator and evaluator subagents.
- `.claude/hooks/`: the guard that refuses the direct `psql` commands it can read other than an `agent_readonly` query, the guard that holds the evaluator to the approved commands, and their tests.
- `init.sh`: installs dependencies, starts the stack with Docker Compose, and waits until every service defined in the compose file is healthy.
- `scripts/db-query.sh`: queries the stack's databases as `agent_readonly`.
- `scripts/check-task-list.sh`: checks `task-list.json` against the rules in `docs/process/task-list.md`, and compares it with the last commit.
- `scripts/check-md-lines.sh`: checks that no Markdown file is longer than 150 lines.
- `permissions.md`: the same permission lists in words.
