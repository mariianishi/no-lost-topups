# Standing decisions

Part of [session-handoff.md](session-handoff.md).

Still valid from earlier sessions:
- The user merges. The main chat merged pull requests 1 to 7, each because the user asked for that one.
- Pull request descriptions have no "Generated with Claude Code" line, and commits no agent co-author.
- Summaries are in one folder per category, `docs/summaries/<category>/`, with the category summary next to its task summaries.
- History and the run list have a fixed height and never scroll sideways, see `docs/decisions/product.md`.
- A Markdown file has at most 150 lines, checked by `./scripts/check-md-lines.sh`.
- `cp .env.example .env` stays off the ask list, and the deny rule for `.env` stays.
  Only the user copies it.
- The user starts Docker themself.
- The evaluator runs only approved commands, enforced by a hook.
  Per-task extra commands go into `.claude/hooks/evaluator-approved.txt`, only with the user's approval.
  The one permanent line there is `pnpm run db:reset`, for the demo database only.
- Nothing in `docs/decisions/` changes while an evaluator runs, because it judges the code against them.
- The guards' parsing of commands is not patched further.
- Postgres is on host port 5434, because other projects hold 5432 and 5433.
- How findings are sorted, the bug task limits and the order of work are in "Work" in the Rules in `AGENTS.md`.
- The missing favicon gets no task.
  Do not plan it again.
- TypeScript is pinned to `~6.0.3`, and log redaction goes by field name and, in Error text, by shape, see `docs/decisions/stack-and-tooling.md`.
- The checkout once moved from `feat/foundation` to `main` with no command from the main chat, so check the branch before every commit.
- A cancelled task that was never detailed may keep empty `verification` and `criteria`.
- Definition of done has three stages, written in `docs/process/verification.md`.
  Evidence of each stage goes in `task-list.json`.
- Task states are `planned`, `active`, `in_review`, `blocked`, `failed`, `done`, `cancelled`, see `docs/process/task-states.md`.
- `AGENTS.md` "Rules", with `docs/process/loop.md` and `docs/process/session-exit.md`, is the single source of truth for rules.
  Other files point to it.
  The instructions live in `AGENTS.md`, and `CLAUDE.md` only imports it.
- Error handling for the evaluator lives in `.claude/agents/evaluator.md`.
- `task-list.json` is the only place where tasks are tracked, and `./scripts/check-task-list.sh` checks it.
  There is no separate progress file.
- Commands that agents may run are listed in `permissions.md`, and anything else needs asking.
  `.claude/settings.json` applies the same lists, so keep them in sync.
- Every task has a `category`: foundation, operator, api, reconciliation, web, integration, load, delivery, in that order.
  A planned `bug` task runs before other planned tasks, and the required tasks follow "Deadline order" in `docs/process/task-list.md`.
- A session can finish only when the Session Exit Checklist in `docs/process/session-exit.md` is fully checked.
- The handoff lives in `handoff/`.
  Only the main chat writes it, and the other agents read it for context.
  It is rewritten each session, and its history is in git.
- The README is written only by a `delivery` task, after the app runs, following `docs/process/readme-outline.md`.
  The export of AI session history is done by the user by hand, so it has no task.
- The headline check is a race between a late webhook and reconciliation on the same top-up.
  Three more race checks are part of the suite: duplicate webhook, button versus timer, stale failed webhook versus reconciliation.
  See `docs/decisions/testing-and-delivery.md`.
- The requirements table must have a task id in every row, except a requirement marked `by user`.
- The load targets are accepted, with a webhook burst of 200 per second.
  High load work starts only when the required tasks before it in "Deadline order" are done.
- Security: the real env file is never committed, and only `.env.example` with placeholders is committed.
  The rules are in `AGENTS.md` "Security".
- Logging uses winston as JSON lines.
  Agents have read-only database access (`agent_readonly`) and fix data only through a `bug` task.
- Webhooks older than 5 minutes are rejected (401, not saved).
  Unreadable events become invalid at once, failing events are retried with backoff and become stuck after 5 attempts.
- Git: one branch per category, named `feat/<category>`, created from `main`.
  One commit per passed task with its related fixes, then push, and the handoff in its own last commit.
  The user merges.
- End-to-end tests use Playwright, and `chrome-devtools-axi` is for the visual comparison, at 1366 x 768.
- The scopes of the roles are conventions.
  The main chat checks `git diff --stat`, `git status` and the validator after each agent run.
- A finding outside the task is sorted as serious or minor, see "Findings outside the task" in `docs/process/task-list.md`.
  Red lint, type check, format check and tests are fixed inside the current task.
- Every session removes the temporary files it made.
- The rounds of a task are counted along the whole chain of `fixes` links, and the third failed round blocks the task.
- `.claude/settings.json` has the key `cleanupPeriodDays`, so that old agent sessions are kept long enough to export.
  Check that Claude Code accepts it.
