# End of a session

Part of [AGENTS.md](../../AGENTS.md), which imports this file.

A session can finish only when every item of the exit checklist is checked, in this order.
Run each command and read its output, and do not check an item from memory.

## Session Exit Checklist
- [ ] Build passes: `pnpm run build`, and `pnpm run typecheck`, `pnpm run lint` and `pnpm run format:check` report no errors and no warnings.
- [ ] All tests pass: `pnpm test`, and `pnpm run test:e2e`.
  The end-to-end check needs the stack from `./init.sh`, and the browser described in "Run and verify".
- [ ] `task-list.json` is updated: every task you touched has its correct `state` and its `evidence`, and no more than one task is `active` or `in_review`.
  `./scripts/check-task-list.sh` passes.
- [ ] No debug code remains.
  `pnpm run lint` enforces `no-console`, `no-debugger` and `no-warning-comments`.
  `grep -rnE "console\.log|debugger|TODO|FIXME" apps packages scripts --include='*.ts' --include='*.mts' --include='*.js' --include='*.mjs' --include='*.vue' --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=build` finds nothing.
  There is no commented-out code.
- [ ] No temporary file is left behind.
  Every file made only for the tasks of this session is deleted or cleaned up: scratch scripts, screenshots, logs, dumps, test output, and the data a test created in the stack.
  `git status` lists no untracked file that is not part of the work.
  A file that a later task still needs stays, and the handoff names it with the reason.
  Files that belong to other tasks or to the user are never deleted.
- [ ] The standard startup path works: `./init.sh` starts every service defined in `docker-compose.yml` and waits until each one is healthy, or running if it has no health check.
  Health checks apply only to services that exist.
- [ ] The docs match the code: "Run and verify" in [run-and-verify.md](run-and-verify.md), and any doc that a change made wrong.
- [ ] No Markdown file is longer than 150 lines: `./scripts/check-md-lines.sh` passes.
  A longer file is split into linked files, and no content is deleted.
- [ ] No secret is committed: `git ls-files | grep -E '(^|/)\.env' | grep -v '\.env\.example$'` prints nothing, and the staged diff has no password, key, or token.
- [ ] Every change except the handoff is committed, or the uncommitted files are listed in the handoff with the reason.
- [ ] `handoff/session-handoff.md` and the files it links are rewritten last, following the instructions inside it, and committed as `docs: update handoff`.

If an item cannot be checked, do not finish the session.
Fix it, or set the task `blocked` with the reason, tell the user, and write it in the handoff.
Before the project has a `package.json`, the items that need code are skipped, and the handoff says so.
