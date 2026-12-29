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

## Updated 2026-12-28: Store API endpoint names
Decision: the store API uses `GET /catalog`, `POST /topups`, `POST /webhooks`, `POST /orders`, `GET /history`, `POST /reconciliation/runs`, `GET /reconciliation/runs`, and `GET` and `PUT /reconciliation/schedule`.
Why: one noun per resource, and the names match the tasks in `task-list.json`.

## 2026-12-26 Shared packages are type checked from source
Decision: every `exports` entry of a shared package has three targets: `@no-lost-topups/source` for the TypeScript source, `types` and `default` for the built files.
`tsconfig.base.json` sets `customConditions` to `@no-lost-topups/source`, and every Node app build config sets `customConditions: []`.
Why: `pnpm run typecheck` and `pnpm run lint` then work in a fresh clone without a build, and an app build still compiles against what Node runs.
Rejected: building the shared packages before every type check and lint (easy to forget, and an old `dist` hides errors), a `paths` alias (the type check could accept an import that fails in Node).
Tests read the source too, so `pnpm test` needs no build.

## 2026-12-28 Where test files go
Decision: unit and database tests live in a `__tests__` folder next to the code they test, for example `apps/api/src/db/__tests__/ledger.db.test.ts`.
The tests of the hooks are in `.claude/hooks/__tests__/`, and the end-to-end tests stay in `e2e/`.
A test helper that is not a test file stays where it is, such as `apps/api/src/db/test-support/`.
Why: the source folders list only the code, and a test is still one step from what it tests.
Rejected: test files beside the source files, one test folder for the whole repository.

## 2026-12-28 One config object per app
Decision: the settings that are fixed in code, URLs and paths included, are in the `config` object that the app's `src/config.ts` exports by default.
The functions that read the environment are named exports of the same file.
Why: one place to find and change a setting.
Rejected: constants spread over the modules that use them.

## 2026-12-28 Types at the bottom of a file
Decision: the top-level types and interfaces of a file are at its end, under a banner comment that says `Types`.
Why: the code of a file is read first.

## 2026-12-28 SQL queries are marked
Decision: every SQL template has a `/* sql */` comment before it, as in `` sql /* sql */ `select 1` ``.
Why: a query is easy to see and to search for, and editors can highlight it.

## 2026-12-28 One folder per topic for endpoints
Decision: in the API and the mock operator, related endpoints are in one folder per topic, such as `payments/` or `topups/`.
Each endpoint has its own file, the folder's `index.ts` collects them, and `app.ts` registers only those index files.
Why: an endpoint is found by its name, and `app.ts` shows what the app serves.
Rejected: all routes in `app.ts`.
