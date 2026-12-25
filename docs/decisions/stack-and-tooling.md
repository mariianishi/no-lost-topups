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

## 2026-12-25 Logging: winston, JSON, no secrets
Decision: all logs go through one winston logger module, as JSON lines.
Every line has a timestamp, a level, a message, and fields such as event_id, topup_id, order_id, buyer_id, reconciliation_run_id, duration_ms, and count.
Never logged: the webhook signature, the shared secret, passwords, tokens, authorization headers, connection strings, and the contents of the environment.
Notes:
- The logger has a redaction format that replaces the value of any field with a sensitive name (signature, secret, password, token, authorization, cookie, anything ending in url that holds credentials) with "[redacted]".
  It runs for every transport, so one forgotten call cannot leak.
- A rejected webhook logs the reason and the event id, and never the signature value.
- Code logs fields it chose, and never a whole request, header set, or environment object.
- A test checks that a log call carrying a secret, a signature, a password, and a connection string writes none of them.
- `console.log` is not used.

Why: JSON lines can be searched and counted, and the optimization phase starts from the logged timings.
Redaction in the logger protects even when a call is written carelessly.
Rejected: `console.log` (no structure, no redaction), redacting by hand at each call site (one miss leaks a secret).
