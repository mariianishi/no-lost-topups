# Stack and tooling decisions

## 2026-12-23 Stack
Decision: TypeScript, Node.js, Hono, Postgres with postgres.js, Vue 3 with Vite, ArkType.
Why: one language across API, mock operator, and UI.
Hono is small and typed.
Postgres gives row locks and unique constraints, and postgres.js keeps the transaction and locking SQL explicit.
ArkType validates inputs and webhook payloads and infers TypeScript types.

Rejected: React and Zod (Vue and ArkType chosen by preference), ORMs and query builders (they hide the locking SQL).

## Updated 2026-12-24: Repository layout: pnpm workspaces
Decision: a monorepo using pnpm workspaces, listed in `pnpm-workspace.yaml`.
Why: the repository has several packages (`apps/web`, `apps/api`, `apps/operator`, `packages/shared`), and pnpm runs scripts across them with `pnpm -r` and `pnpm --filter`.
Dependencies are installed once in a shared store, and a package can use only the dependencies it declares.

Rejected: npm workspaces (the first choice, for having no extra tooling to install), separate repositories.

## 2026-12-24 Error handling: neverthrow
Decision: use the neverthrow library.
Functions that can fail return a `Result` or `ResultAsync`, and the caller must handle both cases.
Why: failures are part of the function's type, so an unhandled case is a compile error.
This fits the rule that an unknown result is pending and never failed, because every error path is handled in one visible place.

Rejected: thrown exceptions with try/catch.

## 2026-12-25 End-to-end tests: Playwright
Decision: automated end-to-end tests use Playwright, and `chrome-devtools-axi` is used by hand for the visual comparison with `docs/design/laptop-dark.png`.
Notes:
- Playwright runs against the real Docker Compose stack, and drives the page as the buyer.
- Its viewport is 1366 x 768, the size of the design screenshot at a scale of 2.
- The browser download is a network call to a host that is not `localhost`, so it is asked first, once.
- `playwright-report/` and `test-results/` are ignored by git.

Why: UI tasks need a repeatable test that runs with the suite, and a hand check cannot be repeated by the next engineer.
`chrome-devtools-axi` is good at looking at the page and at the console and network, which a pass or fail test does not show.

Rejected: `chrome-devtools-axi` only (not repeatable, not part of the suite).

## 2026-12-25 Pinned tool versions
Decision: the root `package.json` sets `packageManager` (pnpm) and `engines` (Node) to the versions the scaffold task installs and runs with.
Why: `./init.sh` and the next engineer then use the same versions that were tested.

## Updated 2026-12-25: Logging: winston, JSON, no secrets
Decision: all logs go through one winston logger module, as JSON lines.
Every line has a timestamp, a level, a message, and fields such as event_id, topup_id, order_id, buyer_id, reconciliation_run_id, duration_ms, and count.
Never logged: the webhook signature, the shared secret, passwords, tokens, authorization headers, connection strings, and the contents of the environment.
Notes:
- The logger has a redaction format that replaces the value of any field with a sensitive name (signature, secret, password, token, authorization, cookie, anything ending in url that holds credentials) with "[redacted]".
  It runs for every transport, so one forgotten call cannot leak.
- A rejected webhook logs the reason and the event id, and never the signature value.
- Code logs fields it chose, and never a whole request, header set, or environment object.
- A test checks that a log call carrying a secret, a signature, a password, and a connection string writes none of them.
- `console.log` is not used, and the ESLint rules `no-console`, `no-debugger` and `no-warning-comments` make lint fail if it is.

Why: JSON lines can be searched and counted, and the optimization phase starts from the logged timings.
Redaction in the logger protects even when a call is written carelessly.
Rejected: `console.log` (no structure, no redaction), redacting by hand at each call site (one miss leaks a secret).
