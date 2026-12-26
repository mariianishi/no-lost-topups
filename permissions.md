# Permissions

Commands an agent may run in this repository.
Anything not listed here needs asking first.
`.claude/settings.json` applies the same lists, so keep the two in sync.

The patterns in `settings.json` match the text of a command, so they are a safety net and not a guarantee.
The real protections are the database grants of `agent_readonly`, `.gitignore`, and the checks of the main chat after each agent run.

## Allowed without asking

Read and search:
- `ls`, `cat`, `head`, `tail`, `wc`, `find` (without `-delete` and `-exec`), `grep`, `rg`, `jq`
- `git status`, `git diff`, `git log`, `git show`, `git branch`, `git ls-files`

Install, build and check:
- `pnpm install`, `pnpm install --frozen-lockfile`
- `pnpm run build`, `pnpm run dev`
- `pnpm run typecheck`, `pnpm run lint`, `pnpm run format:check`
- `pnpm --filter <package> run <script>` for the same scripts
- `./scripts/check-task-list.sh`

Test:
- `pnpm test`, `pnpm run test`, `pnpm --filter <package> test`
- `pnpm run test:e2e`, `pnpm exec playwright test`
- `pnpm exec vitest`, `pnpm exec tsc --noEmit`

Run the stack locally:
- `docker compose up`, `docker compose up -d --build`
- `docker compose build`, `docker compose restart`
- `docker compose down`, `docker compose ps`, `docker compose logs`
- `docker compose exec postgres psql -U agent_readonly ...`, the read-only role, for queries
- `curl` to `localhost` only

Git on a feature branch:
- `git add`, `git commit`, `git switch` (not with `-f`, `-C` or `--discard-changes`), `git restore --staged`

Browser checks, against `localhost` only:
- `chrome-devtools-axi open http://localhost:<port>`, and the subcommands that act on the open page: `snapshot`, `screenshot`, `click`, `fill`, `fillform`, `type`, `press`, `scroll`, `back`, `wait`, `hover`, `resize`, `emulate`, `console`, `network`, `pages`, `selectpage`, `closepage`, `start`, `stop`
- `eval`, `upload`, `dialog`, `drag`, `lighthouse` and the performance subcommands are asked first

## The evaluator

The evaluator is held to the lists by a hook, `.claude/hooks/evaluator-bash-guard.mjs`, and not only by convention.
It runs only what is allowed above, plus the commands in `.claude/hooks/evaluator-approved.txt`, which the user approved for the current task.
Everything else is refused, the "ask first" commands included.
It also refuses `git add`, `commit`, `switch` and `restore`, writing to a file, env files, `curl` to anything but `localhost`, and `psql` with any user but `agent_readonly`.
`cd` inside the repository and `echo` are let through.
The hook reads the text of a command, so it stops an agent that strays and is not a sandbox: an allowed command such as `pnpm test` runs whatever code the repository holds.

## Ask first

- `git push`, `git rebase`, `git merge`, `git reset`, `git checkout -- <path>`, `git stash drop`
- Any `gh` or `gh-axi` command
- Installing a new dependency (`pnpm add`), removing one, or changing a dependency version (`pnpm update`)
- `pnpm exec playwright install`, which downloads a browser
- `docker compose down -v`, and the documented reset command, `pnpm run db:reset`
- `docker compose config`, because it prints resolved environment values
- Deleting files with `rm`, including `node_modules` and build output
- Editing `docs/decisions/` entries, because they record decisions
- Editing the harness: `.claude/`, `permissions.md`, `init.sh`, `scripts/check-task-list.sh`
- Any network call to a host that is not `localhost`

## Never

- Change data in the database by hand (INSERT, UPDATE, DELETE, TRUNCATE, DROP, ALTER), or use a role that can write.
  Wrong data is fixed by a `bug` task
- Commit `.env` files, keys or secrets, or force-add an ignored file (`git add -f`)
- Read, print, copy, edit or write the values of `.env`, `.env.local`, `.env.test`, `.env.development`, `.env.production` and `.env.staging`, with any tool.
  `.env.example` is the only env file an agent reads and edits.
- `rm -rf` on `/`, `~`, or the repository root
- `git push --force`, `-f`, `--force-with-lease` or a `+` refspec
- Editing `CHANGELOG.md` or any generated file by hand
- Skipping hooks or checks, for example `git commit --no-verify` or `git commit -n`
- Running `find` with `-delete` or `-exec`
- `curl` to an `https://` address, or to a URL with `@` in its host part
- Changing a task's `behavior` or `verification` in `task-list.json` just to make it pass
