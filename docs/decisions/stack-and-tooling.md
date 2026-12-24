# Stack and tooling decisions

## 2026-12-23 Stack
Decision: TypeScript, Node.js, Hono, Postgres with postgres.js, Vue 3 with Vite, ArkType.
Why: one language across API, mock operator, and UI.
Hono is small and typed.
Postgres gives row locks and unique constraints, and postgres.js keeps the transaction and locking SQL explicit.
ArkType validates inputs and webhook payloads and infers TypeScript types.

Rejected: React and Zod (Vue and ArkType chosen by preference), ORMs and query builders (they hide the locking SQL).

## 2026-12-23 Repository layout: npm workspaces
Decision: a monorepo using plain npm workspaces.
Why: no extra tooling to install.
Rejected: pnpm, separate repositories.
