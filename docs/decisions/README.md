# Decisions

Decisions are grouped into one file per category.
Each entry has a date, the decision, why, and rejected alternatives.
Read the file that matches your task and skip the rest.

## Categories
- [product.md](product.md): who uses the app, the shop, order and top-up statuses.
  Read when working on features or UI behavior.
- [operator-and-reconciliation.md](operator-and-reconciliation.md): why the operator is a mock, webhook signing, source of truth and when operator data is accepted, reconciliation schedule and marking.
  Read when working on operator, webhook, or reconciliation code.
- [api.md](api.md): the store API: its endpoints, requests and answers, and what it does when the operator fails.
  Read when working on the store API.
- [mock-operator.md](mock-operator.md): how the mock operator behaves: payments, webhook retries, scenarios, test-only controls, state.
  Read when working on the mock operator, or on code that calls it.
- [data-integrity.md](data-integrity.md): ledger, idempotency, transactions, locking, money format.
  Read when working on anything that changes a balance.
- [stack-and-tooling.md](stack-and-tooling.md): languages, frameworks, repository layout.
  Read when setting up or adding dependencies.
- [database.md](database.md): the local stack and its databases, schema assumptions, database URLs, the query script.
  Read when working on the database setup, the schema, connection URLs or queries.
- [testing-and-delivery.md](testing-and-delivery.md): test strategy and deferred work such as high load.
  Read when planning tests or optimization.

## Adding a decision
Put it in the category file it belongs to, with the date as the heading prefix, for example `## 2026-12-24 Signed webhooks`.
Keep each file under 150 lines.

## Changing a decision
Edit the entry in place.
Replace its date with `Updated` and the new date, for example `## Updated 2026-12-24: Signed webhooks`.
Keep only that one date, and do not keep the original date.
The history of earlier versions is in git.
