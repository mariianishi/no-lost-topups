# Testing and delivery decisions

## 2026-12-23 Concurrency check is an automated test
Decision: no UI for the $100 and two $80 scenario.
Why: it is a correctness property, best verified repeatably in tests.
Rejected: UI button.

## 2026-12-23 High load is deferred to a final optimization phase
Decision: build all features first, then measure and optimize for high load.
Why: we get correct behavior first, and optimizing against measured numbers is better than guessing.
Notes:
- Correctness rules (single credit per operation, database locking, idempotency) are not deferred.
- Load targets are not defined yet and must be set before the optimization phase.

Rejected: designing for load up front, which adds complexity before the product works.
