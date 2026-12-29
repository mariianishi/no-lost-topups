# Database and local stack decisions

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
  It then clears the mock operator's payments, see [mock-operator.md](mock-operator.md).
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

## 2026-12-29 The stored balance is kept equal to the ledger by code
Decision: that `buyer.balance_cents` equals the sum of the buyer's ledger entries is left to `appendLedgerEntry` and its tests, and no constraint checks it.
`store_app` can write any value there.
A database that has entries gets the column with `docker compose down` and then `./init.sh`, so that no old API writes an entry while the migration runs.
`init.sh` is not changed, because a fresh clone has no old rows.
Why: a constraint cannot compare a row with a sum of other rows.
