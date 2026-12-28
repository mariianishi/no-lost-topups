# Store API

Part of [README.md](README.md).

## 2026-12-28 Creating a top-up
Decision:
- `POST /topups` takes `{amount_cents, idempotency_key}` in the JSON body.
- The key is any string of 1 to 200 characters, counted as JavaScript counts them, so an emoji counts as 2.
- A key with a NUL or an unpaired surrogate gets 400 `invalid_request`.
- The amount is a whole number of cents from 1 to 2147483647, with no business cap.
- A body with an unknown field, or with a missing or invalid one, gets 400 `invalid_request`.
- The first request answers 201 and a repeat answers 200, with the top-up's current status.
- The answer is `{id, amount_cents, status, status_reason, operator_operation_id, created_at}`.
- A key repeated with another amount gets 409 `idempotency_key_conflict`, and nothing changes.
- A database error gets 500 `internal_error`.

Why: a `currency` field that was ignored would be charged as USD, and a repeat must be safe to send at any time.
Postgres stores no NUL, and writes every unpaired surrogate as the same character, which would make one key out of different ones.
Rejected: the key in a header, a UUID-only key, a demo cap on the amount.

## 2026-12-28 When the operator fails while a top-up is created
Decision:
- The API tries 3 times with 2 seconds for each, on a timeout, a network error or a 5xx answer, and once on any other answer.
- A retry follows at once, with no wait.
- Only a 200 or 201 with a payment that has an `id` and the reference of the top-up counts as success.
  Another answer is not tried again, but a connection that is cut while the answer is read is.
- When no attempt creates a payment, the answer is 503 `operator_unavailable`, and the top-up stays saved as `pending`.
- A repeat of the key calls the operator again, only for a `pending` top-up that has no operator id.
- A payment that the operator returns as `succeeded` or `failed` leaves the top-up `pending`.
- A top-up left `pending` by a 503 is completed by its webhook or by reconciliation when the operator holds its payment, matched by the top-up id.
  T09 and T12 each test this.

Why: the operator creates one payment per reference, so trying again is safe, and only the webhook and reconciliation decide a status.
Rejected: a 201 when the operator was not reached, because nothing would try again, and marking the top-up `failed` at creation.

Known limitations:
- Retries with no wait can all fall inside one short outage of the operator, and add load to an operator that is already failing.
- When the operator never received the payment, no webhook comes and reconciliation can only mark the top-up `not_found`, so only a repeat of the same key creates the payment.

## 2026-12-28 Settings of the `api` container
Decision: Compose passes `DATABASE_URL` from `.env`, and `DATABASE_SERVER` replaces its host and port inside the network.
Why: no password goes into `docker-compose.yml`, and an existing `.env` needs no change.
Rejected: a fallback URL with the placeholder password in Compose, a new required variable in `.env`.
