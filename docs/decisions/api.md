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

## 2026-12-28 Answers of the webhook endpoint
Decision:
- `POST /webhooks` answers 200 `{"received":true}` for a new event and for a repeated one.
- A bad or stale signature gets 401 `{"error":"invalid_signature"}`, and nothing is saved.
- An error of the store gets 500 `{"error":"internal_error"}`.
- A signature is valid for 300 s.
- The signature header must be exactly `t=<digits>,v1=<64 lower-case hex>`.

Why: the operator stops sending on a 200 and tries again on anything else.

## 2026-12-28 Which webhook events are readable
Decision:
- A readable event has `event_id`, `payment.id`, a reference, a positive whole `amount_cents`, a currency, and the status `processing`, `succeeded` or `failed`.
- `event_id` and `payment.id` are readable only at 1 to 200 characters, well-formed and without NUL.
- An amount above 2147483647 or a lower-case currency makes the event unreadable.
- Extra fields are ignored.
- A signed event that is not readable is saved as `invalid` and gets 200.
- A signed body with no readable `event_id` is saved under `sha256:<hash of the body>`.
- A reference that is not a UUID matches no top-up of the store.
- The body is stored as UTF-8 text, with each NUL replaced by U+FFFD, so a body that is not UTF-8 is not kept byte for byte.
- `webhook_event.operator_operation_id` is set only for a readable event.

Why: the same bytes would arrive again, so an error answer only repeats them, and the saved row keeps them for a person to look at.
Rejected: 400 with nothing saved.

## 2026-12-28 Processing a webhook event
Decision:
- When the amount and the currency both differ from the top-up, the reason is `currency_mismatch`.
- An event saves `operator_operation_id` on a matching `pending` top-up that has none.
- When the payment id of an event differs from the recorded one, or is recorded on another top-up, nothing changes, a warning is logged, and the event is marked `processed`.
- Processing is tried 5 times in total, counting the immediate attempt, 1, 5, 30 and 120 s apart, and then the event is `stuck`.
  A higher attempt limit uses 600 s next, and past the end of the list the last delay repeats.
- A sweep for events that are due runs every 1 s, reads at most 100 of them, and processes them one after another.
- When the processing transaction itself fails, the attempt is recorded in a second transaction, and counts like any other.
  When the database cannot be reached, that write fails too, and nothing is counted.

Why: a wrong currency makes the amount meaningless, and an event that cannot succeed must not be tried forever.
An outage of the database must not turn good events `stuck`.

Known limitation: an event whose failure cannot be recorded either is tried again on each sweep.

## 2026-12-28 The webhook secret
Decision: the API does not start without `WEBHOOK_SECRET`.
Compose gives the `api` service the same local placeholder as the `operator` service.
Why: without the secret no webhook can be checked, and the stack must start with an existing `.env`.
Rejected: starting and answering every webhook with 401.

## 2026-12-28 Ordering an item
Decision: `POST /orders` takes `{catalog_item_id, idempotency_key}`, and no other field.
- The key follows the rules of the `POST /topups` key.
- The answer is `{id, catalog_item_id, amount_cents, status, created_at}`, with no balance and no reason, because `rejected` only means that the balance was too low.
- A new order gets 201, whether it is `paid` or `rejected`, and a repeat of the key gets 200 with the saved order.
- A repeat of the key of a rejected order stays `rejected`, even when the balance covers it by then.
- A body that is not valid, or an unknown item, gets 400 `{"error":"invalid_request"}`.
- The same key with another item gets 409 `{"error":"idempotency_key_conflict"}`.
  The key is looked up before the item, so this holds for an unknown item too.
- A database error or a lock timeout gets 500 `{"error":"internal_error"}`, and nothing is written.
- The buyer row is locked `for no key update`, so the payments of a buyer run one after another, and top-ups and webhook credits, which only refer to the row, do not wait behind them.

Why: the history serves the balance, and the answers follow those of `POST /topups`.
Rejected: a separate `unknown_item` error, which the one-page shop cannot cause.

## 2026-12-28 The operation history
Decision: `GET /history` answers `{balance_cents, operations, next_cursor}`.
- Each operation is `{id, type, item_name, amount_cents, status, reason, balance_effect_cents, recovered, created_at}`.
- `type` is `topup` or `order`, and `item_name` is the name of the ordered item, or null for a top-up.
- `reason` is the `status_reason` of a top-up, and null for every order, so the page words "insufficient funds" itself.
- `balance_effect_cents` is the signed amount of the ledger entry of the operation, or 0 without one.
- `recovered` is true when that entry has the source `reconciliation`.
- A page holds 20 operations, there is no `limit` parameter, and unknown query parameters are ignored.
- The cursor is an opaque string in `?cursor=`, and `next_cursor` is null on the last page.
- A bad or empty cursor gets 400 `{"error":"invalid_request"}`, and a database failure gets 500 `{"error":"internal_error"}`.
- Newest first means by the time the operation was created, and equal times are ordered by id, descending.
- Every page carries the balance, read in the same snapshot as its operations.

Why: one answer gives the page all it shows, and a cursor on the creation time stays right while operations are added.
Known limitation: a top-up recovered later keeps its place in the list, so it can be beyond the first page.

## Updated 2026-12-29: The catalog and how the page reaches the API and the operator
Decision: `GET /catalog` answers `{items: [{id, name, price_cents}]}` from the database, ordered by id, or 500 `internal_error`.
The page calls `/api` on its own origin, and the Vite server forwards it to `API_URL`, `http://127.0.0.1:3000` when unset.
The page calls `/operator/scenario` too, and the Vite server forwards that one path of the mock operator to `OPERATOR_URL`.
Why: the page takes names and prices from the one place that charges them, and needs no CORS.
The panel needs only the scenario, so the payments, the reset and the test controls stay out of the page's reach.
Rejected: prices written into the page, CORS on the API or the operator, forwarding every operator path.

## 2026-12-29 Listing only the runs that recovered something
Decision: `GET /reconciliation/runs?recovered=true` answers only the runs that recovered at least one top-up, paged like the full list.
Another value of `recovered` gets 400 `{"error":"invalid_request"}`, and the answer without it is unchanged.
Why: every periodic run is recorded, so the 20 newest runs can all be empty while older ones recovered something.
Rejected: the page reading page after page to find them, not recording empty runs.
