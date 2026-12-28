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

## Updated 2026-12-26: Logging: winston, JSON, no secrets
Decision: all logs go through one winston logger module, as JSON lines.
Every line has a timestamp, a level, a message, and fields such as event_id, topup_id, order_id, buyer_id, reconciliation_run_id, duration_ms, and count.
Never logged: the webhook signature, the shared secret, passwords, tokens, authorization headers, connection strings, and the contents of the environment.
Notes:
- The logger has a redaction format that replaces the value of any field with a sensitive name (signature, secret, password, token, authorization, cookie, anything ending in url that holds credentials) with "[redacted]".
  It runs for every transport, so one forgotten call cannot leak.
- Redaction goes by field name and leans toward hiding, so a harmless field such as `token_count` is redacted too.
- An Error is logged with its message, stack, other fields and cause.
- The errors of an `AggregateError` are written when it is passed alone to `logger`, as the second argument of `logger` or a child logger, as a field value, or as a `cause`.
  A child logger called with the `AggregateError` alone, as in `child.error(agg)`, writes them only if the Error has no message, because otherwise winston hands the logger a copy without them.
- A function is never written, so the `toJSON` of an Error is never called.
  An object with its own `toJSON` that is merged into the line, as in `logger.error('x', obj)`, is written with its own fields, redacted by name, including fields that its `toJSON` leaves out.
- Free text is searched for secrets only in these places:
  - the `message` and `stack` of every line
  - every string in an Error, at any depth: its message, stack, other fields, cause and errors
  - every string of a line that an Error was merged into, as in `logger.error(err)`, `logger.error('x', err)` and `child.error(err)`, including the fields of the child logger.
    The logger knows such a line by its `stack` field, so a line where the caller passes a `stack` field is searched the same way.
- In that text only these shapes are replaced:
  - the user and password of a URL, as in `scheme://user:password@host`
  - the value in `name=value`, where the name is a sensitive one, for example `password=` or `?access_token=`
  - the token after `Bearer`
- A secret in free text with no such marker is not found.
  Examples are `password: x`, a JSON string such as `"password":"x"`, `api_key=x`, a `Basic` authorization value, the rest of an unquoted value after a space or `&`, a URL password with an unencoded `/`, `?`, `#`, `"` or space, and a string that is neither in an Error nor on a line searched as above, such as `{ reason: err.message }`.
- A rejected webhook logs the reason and the event id, and never the signature value.
- Code logs fields it chose, and never a whole request, header set, or environment object.
- A test checks that a log call carrying a secret, a signature, a password, and a connection string writes none of them.
- `console.log` is not used, and the ESLint rules `no-console`, `no-debugger` and `no-warning-comments` make lint fail if it is.

Why: JSON lines can be searched and counted, and the optimization phase starts from the logged timings.
Redaction in the logger protects even when a call is written carelessly.
Rejected: `console.log` (no structure, no redaction), redacting by hand at each call site (one miss leaks a secret).

## Updated 2026-12-26: Every service in Compose, migrations as a separate step
Decision: Docker Compose runs Postgres, the store API, the mock operator and the web app from the database task of the foundation (T02), not from the tooling task before it, and each service has a health check.
`./init.sh` runs the migrations and the seed as a separate step, after Postgres is healthy and before it waits for the other services.
Why: every later task can test against the real stack, and `docker compose up --wait` then waits only for long-running services, so a one-shot migrate container cannot make it fail.
Rejected: a one-shot `migrate` service in Compose (`--wait` can treat its exit as a failure), migrations inside the API process at startup (a failed migration would only show as an unhealthy API).

## 2026-12-26 TypeScript 6.0
Decision: TypeScript is pinned to `~6.0.3` in the pnpm catalog, although 7.1 exists.
Why: `typescript-eslint` supports TypeScript below 6.1 only, and typed lint rules matter more than the newest compiler.
Rejected: TypeScript 7 without typed linting.

## 2026-12-26 Store API endpoint names
Decision: the store API uses `POST /topups`, `POST /webhooks`, `POST /orders`, `GET /history`, `POST /reconciliation/runs`, `GET /reconciliation/runs`, and `GET` and `PUT /reconciliation/schedule`.
Why: one noun per resource, and the names match the tasks in `task-list.json`.

## 2026-12-26 Shared packages are type checked from source
Decision: every `exports` entry of a shared package has three targets: `@no-lost-topups/source` for the TypeScript source, `types` and `default` for the built files.
`tsconfig.base.json` sets `customConditions` to `@no-lost-topups/source`, and every Node app build config sets `customConditions: []`.
Why: `pnpm run typecheck` and `pnpm run lint` then work in a fresh clone without a build, and an app build still compiles against what Node runs.
Rejected: building the shared packages before every type check and lint (easy to forget, and an old `dist` hides errors), a `paths` alias (the type check could accept an import that fails in Node).
Tests read the source too, so `pnpm test` needs no build.

## 2026-12-26 The local stack and its databases
Decision:
- Every port is bound to 127.0.0.1: web 5173, API 3000, operator 3001, Postgres 5434.
  Postgres listens on 5432 inside the Compose network, and the host port avoids a Postgres that already runs on the machine.
  The API and the operator answer `GET /health` with 200 `{"status":"ok"}`.
- Postgres is `postgres:18-alpine`, with the volume `postgres-data`.
  The apps are built by one `Dockerfile` on `node:26-alpine`, and the web app is served by `vite preview`.
- `store` is the demo database and `store_test` the test database.
  `store_owner` owns both, and runs migrations, seed, grants and reset.
  The app connects as `store_app`, with SELECT, INSERT and UPDATE, no DELETE, no schema changes, and no UPDATE of `ledger_entry`.
  The superuser `postgres` only creates and alters the roles and databases.
  `agent_readonly` has SELECT only.
  None of the three is a superuser.
- A new table gets SELECT, INSERT and UPDATE for `store_app` and SELECT for `agent_readonly`, unless `apps/api/src/db/grants.ts` takes some away.
  A migration holds no GRANT, and no default grant covers sequences, so use identity columns.
- Tests of what the app may do connect as `store_app`, and `store_owner` only prepares and cleans.
  No test statement runs as the superuser.
- The role passwords come from the database URLs.
- Migrations are SQL files `apps/api/migrations/NNNN_name.sql`, run in name order by a runner of our own.
  Each runs with its `schema_migrations` record in one transaction, under an advisory lock.
- `pnpm run db:setup` creates, migrates and seeds, and inserts only missing seed rows.
  `pnpm run db:reset` truncates the data tables and seeds again in one transaction, and keeps `schema_migrations`.
- Every connection pool has 10 connections, a lock timeout of 2 s, a statement timeout of 5 s and a connect timeout of 5 s.

Why: one command gives the same stack on every machine, and a migration runner of this size needs no dependency.
Rejected: a migration tool or an ORM, a separate web server image for the web app.

## Updated 2026-12-28: Schema assumptions
Decision:
- Amounts are `integer` cents, so one row holds at most 2147483647.
- Top-up and order ids are UUIDs, the demo buyer is id 1, and the catalog ids are `headphones`, `keyboard` and `phone-case`.
- A top-up ledger entry requires `source`, and a payment entry has none.
- `reconciliation_run_id` is set exactly when `source` is `reconciliation`.
- A webhook event requires `event_id`, and its `payload` is text.
- A ledger entry has the buyer and amount of its top-up or order, and only a confirmed top-up or a paid order has one.
  Two composite foreign keys hold this, with the generated columns `order.debit_cents` and `ledger_entry.cause_status`.
  So the status, buyer and amount of a row with an entry cannot change.

Why: the database itself refuses as many forbidden states as these constraints express.
The database leaves this to code:
- a confirmed top-up or paid order that has no entry
- a balance below zero, which the order payment prevents with its buyer lock and funds check
- a true `source` and reconciliation run, since only the existence of a named run is checked
- the other columns of a credited top-up, such as `status_reason`
- anything `store_owner` or `postgres` changes, since they can update or delete entries and drop the constraints
Rejected: checking the match only in code, which one bug could skip.

## 2026-12-26 Database URLs that are refused
Decision: a database URL starts with `postgres://` or `postgresql://`, and has no `@` after its host part.
In a password, `/`, `?` and `#` are percent-encoded as `%2F`, `%3F` and `%23`, and an `@` anywhere after the host is written `%40`.
`parseDatabaseUrl` refuses any other URL before anything connects, with a fixed message that holds no part of it.

Why: an unencoded `/`, `?` or `#` makes the start of a password a host and the rest a database name, and errors and logs print both.
Rejected: masking the text at each place that prints it, because one miss leaks the password.

## 2026-12-28 A database URL names the database and server that are used
Decision:
- A database URL takes no query parameter, needs one host, takes no `%` in the host or database name, and no port 0.
  So `sslmode=require` is refused too, and a hosted Postgres that needs it would need this decision changed.
- The app, owner and superuser URLs must name the same server as written.
  `localhost` and `127.0.0.1` differ.
- `db:setup` and `db:reset` compare `current_database()` with the name in the URL before they write.

Why: the driver lets `?dbname=`, `?host=` and `?port=` override the rest of the URL, so a reset could empty another database than the one it named.
Rejected: allowing a list of harmless parameters, because nothing needs one today.

## 2026-12-28 Agents query Postgres with scripts/db-query.sh
Decision:
- `scripts/db-query.sh` connects as `agent_readonly`, takes a database and SQL, and is the only allow rule for a query.
- A `PreToolUse` hook for every Bash command, `.claude/hooks/project-bash-guard.mjs`, also refuses the direct `psql` commands it can read, other than an `agent_readonly` query.
- Neither is a sandbox, and `permissions.md` lists what they cannot stop.

Why: an allow rule that matches the start of a command also matches a later `-U postgres`, and a hook that reads the text of a command does not see what the shell makes of it.
The script sees the arguments after the shell has expanded them.
Rejected: patching the hook's parsing for each shell form, deny rules (too many ways to write the user), a password for every login inside the container (the passwords of a local stack are the placeholders in `.env.example`).
