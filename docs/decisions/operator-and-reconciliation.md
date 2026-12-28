# Payment operator and reconciliation decisions

How the mock operator behaves is in [mock-operator.md](mock-operator.md).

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

## 2026-12-28 A reconciliation run
Decision:
- `POST /reconciliation/runs` takes no body, finishes the run before it answers, and answers 201 with `{id, trigger, started_at, finished_at, recovered_count, recovered: [{topup_id, amount_cents}]}`.
- `GET /reconciliation/runs` answers `{runs, next_cursor}` with runs of that shape, newest first, 20 per page, and a bad cursor gets 400 `{"error":"invalid_request"}`.
- A second run during a run gets 409 `{"error":"reconciliation_in_progress"}`, and no run is recorded.
- When the operator fails partway, the run stops and answers 503 `{"error":"operator_unavailable"}`, and a database failure gets 500 `{"error":"internal_error"}`.
  Credits already committed stay and are counted, and `finished_at` stays null to mark the run unsuccessful.
  So "nothing changes" for an unreachable operator means that nothing more changes.
- A run checks all `pending` top-ups of any age and the `failed` ones created in the last 24 hours, looking each up by its reference, oldest first.
- It then lists the operator payments since the start of the last successful run, or all without one, and logs those with no top-up of ours.
- Lookups use the retry policy of payment creation, 3 attempts of 2 s.
- A top-up whose payment is still being created can be marked `not_found`, and a later run credits it.
- The advisory lock of a run is held during the operator calls, but no transaction or row lock is.
- A payment that the store cannot read, such as one with an unknown status, is logged as `unreadable_payment` and skipped, and the run continues, so one bad payment cannot block every run.
- A lookup answer that is not a payment list, or that names another reference, stops the run with 503.
- A run does not check `confirmed` top-ups, so it logs nothing when the operator disagrees with one, and only a webhook does.

Why: the page shows the result of the button at once, and a correct credit is never undone because a later lookup failed.
Rejected: a status column for runs (needs a migration), and a grace period for new top-ups.
Known limitation: the list of runs cannot tell a running run from a failed one, as both have no `finished_at`.

## 2026-12-28 The periodic job and its switch
Decision:
- `GET` and `PUT /reconciliation/schedule` answer 200 with `{enabled, interval_ms}`.
- `PUT` takes `{"enabled": boolean}`, and anything else gets 400 `{"error":"invalid_request"}` with no change.
- The first run comes one interval after the start or after switching on, and switching on while on does not postpone it.
- Switching off cancels the next run, and a running one finishes without `PUT` waiting for it.
- The next run comes one interval after the previous one ends.
- A tick during another run is skipped and logged, and a failed run is tried again at the next tick.
- The interval is `RECONCILIATION_INTERVAL_MS`, default 30000, and a bad value stops the API from starting.
- There is no handling on shutdown, so a cut-off run keeps no `finished_at`.
- The start of the job and each change of the switch are logged.
- Every periodic run is recorded, also one that recovers nothing.
- End-to-end tests switch the job off while they run, and on again after.

Why: the job stays one timer in the API process, and tests decide when a run happens.
Known limitations:
- The 20 newest runs can all be empty after 10 minutes.
- A killed end-to-end run leaves the job off until the API restarts.
