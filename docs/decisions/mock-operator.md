# Mock operator decisions

How the mock payment operator behaves.
Why we have a mock at all is in [operator-and-reconciliation.md](operator-and-reconciliation.md).

## 2026-12-24 Webhook retries by the mock operator
Decision: if the store does not answer 2xx within 5 seconds, the operator retries up to 3 times, after 2, 10, and 30 seconds, and then gives up.
All values are configurable.
Each webhook has an event ID, the same on every retry.
Why: the store saves the event first and answers fast, so retries are rare.
Reconciliation is the safety net, and the demo should show it recovering, so retries stay short.
Notes:
- The dropped scenario loses all attempts, with no retries.
- The delayed scenario sends the first attempt after the delay.
- Retries apply when the store is down or errors.

Rejected: retries over days like real operators (they would hide the need for reconciliation in the demo), no retries (every short outage would need reconciliation).

## 2026-12-24 Create payment is idempotent by our top-up ID
Decision: the store sends its top-up ID as the idempotency reference when it creates a payment at the operator, and retries on a timeout.
The operator returns the same payment for the same reference.
Why: after a timeout we do not know if the payment was created, and a retry must not create a second one.
If the operator never received the request, reconciliation later marks the top-up pending with not_found.
Rejected: no retry (a timeout would lose the top-up), retry without a reference (duplicate payments).

## 2026-12-26 Panel scenario applies to new top-ups until changed
Decision: the scenario chosen in the Mock operator panel applies to every new top-up until it is changed, and the panel label reads "What happens to new top-ups?".
The scenario is read when the operator creates the payment, so a repeated create with the same reference does not apply it again.
Why: a test or a demo can set it once and run several top-ups, and the label says what it does.
Rejected: a scenario that applies to the next top-up only (each top-up would need the panel again).

## 2026-12-26 Test-only operator controls
Decision: the operator has test-only controls that make a payment still processing, change its amount or currency, and resend its webhook.
They are on only in dev and test, and switched off by configuration everywhere else.
The panel does not show them.
Why: the reconciliation cases for still processing, amount_mismatch, currency_mismatch and data that later matches cannot be produced by the four panel scenarios, and must be tested.
Rejected: always-on controls (a mock that might be deployed should not let anyone rewrite payments), no controls (those cases would go untested).

## 2026-12-26 Operator state in memory
Decision: the mock operator keeps its payments and its scenario in memory.
Known limitation: a restart of the operator loses its payments, so a top-up still pending in the store then ends up pending with not_found after the next reconciliation.
Why: the operator is a mock, and its own durability is not what the project demonstrates.
Rejected: a database for the operator (more code and a schema for a mock).

## 2026-12-28 Payments of the mock operator
Decision:
- A new payment is `succeeded` at once, or `failed` at once under the `fail` scenario.
- A create with a known reference and the originally requested amount returns the same payment, and with another amount it is refused with 409.
- The create request carries no currency, and the operator sets `USD`.
- The payment list can be filtered by the reference.
- `POST /reset` removes every payment and is always on, unlike the test-only controls.
- `pnpm run db:reset` also calls it, after the database reset, and fails if the operator does not answer 2xx.

Why: a second amount for one reference is a mistake of the caller, and returning the old payment would hide it.
Reconciliation needs the reference filter to tell `not_found` for a top-up that has no operation id.
A demo reset that left payments behind would leave the operator and the store disagreeing.
Rejected: returning the first payment for a changed amount, a reset that the test-only setting switches off, a `db:reset` that only warns when the operator cannot be reached.

## 2026-12-28 Webhooks of the mock operator
Decision:
- Each new payment sends a JSON POST `{event_id, payment}`.
- The header is `Operator-Signature: t=<Unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`, with the send time of the attempt.
- Only a 2xx answer counts as delivered, and a redirect is not followed.
- A retry delay starts when the failed attempt ends.
- The number of delays is the number of retries, and a delay of 0 is allowed.
- `POST /reset` cancels waiting retries and aborts requests in flight.
- `WEBHOOK_URL` is an http or https URL without a user or password, and an empty timeout or delay list means the default.
- Docker Compose falls back to the placeholder `local-only-webhook-secret` when `.env` sets no `WEBHOOK_SECRET`.

Why: signing the sent bytes lets the store check them before it reads them, and a delay counted from the end of an attempt keeps two attempts from overlapping.
A reset that left retries running would deliver events of a demo that was already cleared.
The fallback lets an older `.env` work, and it is an exception to keeping passwords out of the Compose file.
Rejected: requiring the secret in `.env` (every `docker compose` command would fail until a user added it).

## 2026-12-28 Scenarios and test controls
Decision:
- `GET` and `PUT /scenario` read and set `{scenario, delay_seconds}`, where the delay is 0 to 3600 seconds and 5 when a `PUT` omits it.
- `delay` makes the payment `succeeded` at once, and only its webhook waits.
- `fail` makes the payment `failed` at once, and sends its webhook at once.
- `drop` sends no webhook, and logs `webhook dropped`.
- An event holds the payment as it was when the event was made.
- `POST /reset` also restores `deliver` and 5 seconds, so a reset counts as a change of the scenario.
- `PATCH /test/payments/{id}` sets the status `processing`, `succeeded` or `failed`, the amount, or a currency of three letters, and sends no webhook.
- `POST /test/payments/{id}/webhook` sends the current payment as a new event, with a new `event_id`.
- The test controls are on only when `OPERATOR_TEST_CONTROLS` is `true`, which Docker Compose falls back to.
- `PUT /scenario` and `PATCH` refuse unknown fields with 400, while `POST /payments` ignores them.
- A resend does not cancel an earlier event that is still retrying, so the store can receive an older version of a payment after a newer one.

Why: a delayed or dropped webhook leaves a payment that reconciliation can recover, and the tests need a payment that is processing, upgraded or does not match.
A resend with the old `event_id` would be dropped by the store as a duplicate.
A demo reset should leave a clean operator, and tests should not pass a scenario on to each other.
Rejected: a reset that keeps the scenario, controls that are off unless `.env` switches them on.
