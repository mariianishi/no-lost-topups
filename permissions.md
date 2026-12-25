# Permissions

Commands an agent may run in this repository.
Anything not listed here needs asking first.

## Allowed without asking

Read and search:
- `ls`, `cat`, `head`, `tail`, `wc`, `find`, `grep`, `rg`, `jq`
- `git status`, `git diff`, `git log`, `git show`, `git branch`

Install and build:
- `pnpm install`, `pnpm install --frozen-lockfile`
- `pnpm run build`, `pnpm run dev`
- `pnpm run typecheck`, `pnpm run lint`, `pnpm run format:check`
- `pnpm --filter <package> run <script>` for the same scripts

Test:
- `pnpm test`, `pnpm --filter <package> test`
- `pnpm exec vitest`, `pnpm exec tsc --noEmit`

Run the stack locally:
- `docker compose up`, `docker compose up -d --build`
- `docker compose down`, `docker compose ps`, `docker compose logs`
- `docker compose exec postgres psql -U agent_readonly ...`, the read-only role, for queries
- `curl` to `localhost` only

Git changes on a feature branch:
- `git add`, `git commit`, `git switch -c`, `git restore --staged`

Browser checks:
- `chrome-devtools-axi` against `localhost` only

## Ask first

- `git push`, `git rebase`, `git merge`, `git reset`, `git checkout -- <path>`, `git stash drop`
- `gh` commands that create or change anything, such as opening a PR
- Installing a new dependency (`pnpm add`), removing one, or changing a dependency version (`pnpm update`)
- `docker compose down -v`, and the documented reset command
- Deleting files outside `node_modules` and build output
- Editing `docs/decisions/` entries, because they record decisions
- Any network call to a host that is not `localhost`

## Never

- Change data in the database by hand (INSERT, UPDATE, DELETE, TRUNCATE, DROP, ALTER), or use a role that can write. Wrong data is fixed by a `bug` task
- Commit `.env` files, keys or secrets, or force-add an ignored file (`git add -f`)
- Read, print or copy the values of `.env`
- `rm -rf` on `/`, `~`, or the repository root
- `git push --force` to a shared branch
- Editing `CHANGELOG.md` or any generated file by hand
- Skipping hooks or checks, for example `git commit --no-verify`
- Changing a task's `behavior` or `verification` in `task-list.json` just to make it pass
