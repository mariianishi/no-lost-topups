# Testing

Part of [architecture.md](architecture.md).

- Concurrency: two simultaneous $80 payments on a $100 balance, one paid, one rejected.
- Recovery: dropped webhook, reconcile, late webhook arrives, balance unchanged.
- Headline check (race): a late webhook and a reconciliation run process the same top-up at the same moment, and it is credited once, over many repeated runs with random timing.
- Duplicate webhook race: the same event ID arrives twice at the same moment, and it is stored once and credited once.
- Button versus timer: a manual reconciliation and the periodic job start together, and one run happens with no double recovered count.
- Stale failed webhook race: a failed webhook and a reconciliation that sees succeeded run together, and the top-up ends confirmed and credited once.
- Isolation: two buyers, balances and history do not mix.
- Signature: webhook with a bad signature is rejected.
- Old webhook: a webhook with a timestamp older than the limit gets 401 and is not saved.
- Broken event: an unreadable signed event becomes invalid at once and is not retried, an event that keeps failing becomes stuck after 5 attempts, and other events are still processed.
- Log redaction: a log call that carries a secret, a signature, a password, and a connection string writes none of them.
- Restart: an event saved but not processed is processed after the restart, and credited once.
- Atomicity: if processing fails midway, neither the status nor the ledger changed.
- Unknown result: an unreadable webhook or an unreachable operator leaves the top-up pending.
- Idempotency: same Pay key sent twice creates one order, and the same key with a different item is rejected.
- Add money key: the same key sent twice creates one top-up, and the same key with a different amount is rejected.
- Create payment retry: a retried create call produces one operator payment.
- Webhook retry: a retry that arrives after the first was saved is stored once.
- Upgrade: a failed top-up whose payment the operator later reports as succeeded becomes confirmed through reconciliation, never through a webhook alone.
- Mismatch: a wrong amount or currency leaves the top-up pending with its reason, and it is credited once the operator's data matches.
- Not found: a top-up the operator does not know stays pending with not_found.
- Final state: a contradicting event never changes a confirmed top-up.
- Stored balance: buyer.balance_cents equals the sum of the buyer's entries after refused, rolled back and concurrent credits, and the migration that adds it fills it.

The headline check is `apps/api/src/__tests__/headline-race.db.test.ts`.
The duplicate webhook, button versus timer and stale failed webhook races are in `apps/api/src/__tests__/race-checks.db.test.ts`.
The Recovery check is `one run confirms what the operator has as paid, and flags the others` in `apps/api/src/reconciliation/__tests__/reconciliation.db.test.ts`.
In the stack, with a dropped webhook, it is `e2e/reconciliation.spec.ts`.
The Restart check is `index.ts processes a saved event at startup, and a later one by its sweep` in `apps/api/src/webhooks/__tests__/startup.db.test.ts`.
The Isolation check is `apps/api/src/__tests__/isolation.db.test.ts`.
The Stored balance checks are in `apps/api/src/db/__tests__/ledger.db.test.ts` and `migrate.db.test.ts`.

The load check of the targets in "Load targets" is in `load/`, and `playwright.load.config.ts` runs it.
`pnpm test` runs only its unit tests, in `load/__tests__/`.
