# Payment operator and reconciliation decisions

## 2026-12-23 Mock payment operator
Decision: build a mock operator that supports both webhooks and a query endpoint.
Why:
- Simpler to build and run than Stripe: no account, keys, or network.
- The task allows a mock and requires both data paths in that case.
- Lets us drop or delay a webhook on demand, so recovery can be shown and tested repeatably.
- Tests run offline and fast.

Trade-off: it is only as realistic as we make it, so we shape it like Stripe (payment object with status, signed webhooks) behind a small adapter interface.
Rejected: Stripe test mode (losing a webhook is manual and hard to repeat, it needs keys and the Stripe CLI, tests depend on the network), Apple Pay or Google Pay test (device and domain setup, nothing gained for reconciliation).

## Updated 2026-12-25: Signed webhooks with a time limit
Decision: webhooks carry an HMAC-SHA256 signature over timestamp and body, using a shared secret.
The timestamp is the moment the operator sends that attempt, so every retry and every delayed webhook is signed with a fresh timestamp.
The store rejects a webhook whose timestamp is more than 5 minutes away from its own clock.
The limit is configurable.
A rejected webhook gets a 401, is not saved, and is logged with the reason and never the signature.
Why: the store must not trust unauthenticated calls that change balances, and a captured request must not work forever.
A webhook that is genuinely late is not blocked by this, because reconciliation recovers it from the operator's data.
Rejected: unsigned webhooks, no time limit (a captured request could be replayed at any time).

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

## Updated 2026-12-26: Source of truth and when operator data is accepted
Decision: the operator is the source of truth for payment facts: whether a payment exists, its status, and the amount charged.
The store is the source of truth for intent (what the buyer requested) and for the balance (the ledger).
Webhooks are the fast path, and reconciliation is the corrector.
Webhooks and reconciliation use one shared function, so both apply the same checks.
Only reconciliation looks payments up at the operator's query endpoint.

A top-up is credited only if all of these hold:
- The data is authentic: a valid webhook signature with a timestamp inside the limit, or data fetched directly from the operator API.
- It matches a pending top-up of ours.
  The match uses our own top-up ID, sent to the operator as a reference, because a fast webhook can arrive before we save the operator's operation ID.
- The operator status is succeeded.
- The amount equals the requested amount and the currency is USD.
- The top-up is not already confirmed (a failed top-up can still be upgraded, see the cases).

Cases (W is a webhook, R is reconciliation):
| Case | Status | status_reason | Credit |
|---|---|---|---|
| Succeeded, amount and currency match (W or R) | confirmed | null | yes |
| Operator says failed (W or R) | failed | operator_declined | no |
| Operator says still processing | pending | unchanged | no |
| Succeeded, amount differs | pending | amount_mismatch | no |
| Succeeded, currency is not USD | pending | currency_mismatch | no |
| Pending with a mismatch reason, and the operator's data now matches (W or R) | confirmed | null | yes |
| Operator says failed, top-up is pending with a mismatch reason | failed | operator_declined | no |
| R: operator has no record of our pending top-up | pending | not_found | no |
| R: top-up is failed (created in the last 24 hours), operator says succeeded and matches | confirmed | null | yes |
| W: succeeded for a failed top-up | failed | unchanged | no |
| Signed webhook is unreadable or has an unknown status | pending | unchanged | no |
| R: operator unreachable, timeout, or 5xx | unchanged | unchanged | no |
| Invalid signature (401) | unchanged | unchanged | no |
| Webhook timestamp older than the limit (401) | unchanged | unchanged | no |
| Duplicate or late event for a finished top-up | unchanged | unchanged | no |
| Operator says failed or not found for a confirmed top-up | confirmed | unchanged | no |
| Event or operator payment with no top-up of ours | no top-up | none | no |

Notes on the cases:
- In the status_reason column, null means the reason is set to null, and unchanged means the reason is not written and keeps the value it had.
  The same holds for unchanged in the status column.
- A not_found top-up is checked again on every run and is credited once the operator knows the payment and the data matches.
- Reconciliation re-checks a failed top-up only if it was created in the last 24 hours, so the set it checks stays bounded.
  After that, a failed top-up is final.
- A webhook alone never upgrades a failed top-up.
  Only reconciliation does, which also corrects a wrong failed caused by a stale webhook.
- If the operator is unreachable, the run fails, nothing changes, and the next run retries.
- Every case that changes nothing, or leaves a top-up pending with a reason, writes a log line.
- Manual review is needed for amount_mismatch, currency_mismatch, a confirmed top-up the operator disagrees with, and an operator payment with no top-up of ours.

Why: crediting without agreement between intent and operator data could give the buyer money they did not pay for.
A failed to confirmed upgrade only adds a credit, so nothing is reversed, and the operator operation ID still prevents a double credit.
A confirmed top-up never changes, because undoing a credit would need refund behavior, which is out of scope.
Trade-off: a stale failed webhook can show failed until the next reconciliation, which is at most one interval, or until the button is pressed if the periodic job is off.
Rejected: a lookup at the operator on every unusual webhook (extra calls and code to guard a rare stale event, and reconciliation already corrects a wrong failed), crediting whatever amount the webhook reports (hides errors), a needs_review status (we keep three statuses, and status_reason already marks the cases for manual review), automatic reversal of confirmed top-ups (the ledger is append-only).

## Updated 2026-12-24: Reconciliation runs manually and periodically
Decision: a button and a periodic job, both calling the same logic.
Why: the periodic job recovers missed operations automatically, and the button makes recovery visible in a demo.
Notes:
- Interval is configurable, default 30 seconds.
- Timer runs inside the API process.
- A Postgres advisory lock prevents overlapping runs.
- The periodic job has an on/off switch in the UI, so a check can be triggered at an exact moment during testing.
- The switch is held in memory and the job is on after a restart.
- Known limit: with several API instances, each has its own switch and its own timer, so turning it off affects only the instance that got the request.

Rejected: button only, because recovery would depend on a person.
Rejected for now: storing the switch in a one-row settings table in the database.
It would make the switch shared by all instances and keep it across restarts.
We did not do it because the demo runs a single API instance, so the table would add a schema, a read before every timer tick, and tests, with no benefit today.
Revisit it if the API ever runs with more than one instance.

## 2026-12-23 Recovered operations are marked
Decision: each ledger entry stores its source (webhook or reconciliation), and a reconciliation entry also stores the reconciliation run that created it.
History shows a "Recovered" badge on reconciliation entries.
The reconciliation section lists what each run recovered.
Why: the task requires showing which operations were restored.
The top-up status stays the outcome, and the source says how we learned it.
Rejected: a reconciled status (mixes outcome with how we learned it, and breaks for a reconciled failure), a log of every webhook with its outcome (more than the task needs).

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
