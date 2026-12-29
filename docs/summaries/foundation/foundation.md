# Foundation category summary

## What was built
Foundation is the base for the store.
It has no shop features yet: nobody can top up or order.

- The workspace with its build, type check, lint, format check and tests, and a logger that writes JSON lines with secrets redacted (T01, T22, T24).
- A local stack in Docker Compose: Postgres with a demo and a test database, the store API, the mock operator and the web app (T02).
- Database roles with limited rights, so the app cannot delete rows or update ledger entries (T26).
- Checks on database URLs, a read-only query script, and guards on agent commands (T25, T27, T28).
- The ledger: the only code that writes and sums ledger entries, and a database check that each entry matches its top-up or order (T03).
- A browser test that the web page loads (T04).

The API and the operator only answer `GET /health`, and the web page is a placeholder.
Nothing calls the ledger yet.

T22 and T27 failed their evaluation and were fixed by T24 and T28, and T23 was cancelled.
Each task's own summary in this directory has its details.

## How to try it myself
Run from the repository root.
If your `.env` is older than T26, first run `cp .env.example .env` and `docker compose down -v`, which deletes the local data.

1. `./init.sh` ends with `Ready`.
2. `curl -i http://localhost:3000/health` and `curl -i http://localhost:3001/health` return 200 and `{"status":"ok"}`.
3. Open `http://localhost:5173/`.
   It shows the heading `No Lost Top-ups`.
4. `./scripts/db-query.sh store "select name, price_cents from catalog_item"` lists Headphones 8000, Keyboard 8000 and Phone case 3000.
5. `pnpm exec vitest run --project database apps/api/src/db/__tests__/ledger.db.test.ts` reports 32 passed.
6. `pnpm test` reports 387 passed.
7. `pnpm run test:e2e` reports 1 passed.
   It needs `pnpm exec playwright install chromium` once on each machine.

## Bugs found
- The type check skipped the app tests, and a logged Error lost its message (T22).
- Some Errors could still write a secret to the log (T24, covered by `packages/shared/src/__tests__/logger.test.ts`).
- A malformed database URL could print its password (T25, covered by `apps/api/src/db/__tests__/database-url.test.ts`).
- `db:reset` could empty another database than the one it named, and an allow rule let `psql` run as any user (T27, fixed by T28, covered by `commands.db.test.ts` and `check-command.test.mjs`).
- The `pnpm --filter` allow rules also approved `pnpm --filter <package> exec` (fixed after T04, covered by `check-command.test.mjs`).

## Not tested, not finished, known limitations
- The webhook and reconciliation tables exist, and no code uses them yet.
- The ledger migrations were not applied to a fresh data volume.
- The command guards are not a sandbox, see "Known limits" in `permissions.md`.
- The logger still misses some forms of a secret.
- Other minor findings are listed in `handoff/session-handoff.md`.
