# The load category

## What was built
- A load check: one command that runs the four load scenarios against the running stack and prints MET or MISSED for each target (T19).
- A stored balance per buyer, so a payment no longer adds up the whole ledger (T20).
- All 14 targets were met in three runs in a row, each with 100,000 top-ups in the database.

## How to try it myself
1. A database with data from before T20 needs `docker compose down` first, which keeps the data. Then run `./init.sh`.
2. Close any page of the web app, then run `pnpm run db:reset`: it empties the demo database.
3. `pnpm exec playwright test --config playwright.load.config.ts` takes about 3 minutes and ends with `load: 14 of 14 targets met`.
4. `pnpm run db:reset` again to restore the demo data.

## Bugs found
- No bug in the product.
- Payments at 50 at once were at or over the 300 ms target: 288 to 384 ms.
  Cause: each payment added up the whole ledger while holding the buyer lock.
  Fix: the stored balance, after which the three runs gave 69.8, 97.3 and 97.4 ms.
  Covered by the load check and by the balance tests in `apps/api/src/db/__tests__/`.

## Not tested, not finished, known limitations
- One target changed after a miss, with the user's yes: a payment during a reconciliation run must be under twice the idle time, or under 20 ms.
- The numbers are from one laptop with Docker Compose, and are not a capacity promise.
- Only code keeps the stored balance equal to the ledger, and the load check does not compare them.
- A credit waits for the buyer's payments, and a very long queue was not tested.
- A double credit or a negative balance failing the load run is covered by unit tests only.
