# Operator category

## What was built
- A mock payment operator that creates, gets and lists payments, one per top-up reference.
- Signed webhooks with retries after 2, 10 and 30 seconds.
- Scenarios (`deliver`, `delay`, `drop`, `fail`) and test-only controls for the cases reconciliation must handle.
- `pnpm run db:reset` also resets the operator.

## How to try it myself
The steps of [T05](T05.md), [T06](T06.md) and [T07](T07.md), in that order, after `./init.sh`.

## Bugs found
- The test for a reset with no operator never tried to connect, because it used a port that `fetch` blocks.
  [T29](T29.md) fixed it, and `db:reset fails when no operator listens, with the rows reset` covers it.

## Not tested, not finished, known limitations
- The store does not receive webhooks yet, so every attempt ends with 404 until T09.
  T09 has to change the end-to-end test that expects this.
- The operator keeps payments, the scenario and waiting webhooks in memory, and `./init.sh` restarts it.
- Its endpoints need no authentication.
