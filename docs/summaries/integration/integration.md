# The integration category

T17 and T18 are both `done`, with no `bug` task.

## What was built
- The headline check: a late webhook and a reconciliation run race on one top-up 100 times, with no double credit.
- Race checks for a webhook event sent twice, a manual run against the timer, and a stale failed webhook against reconciliation.
- A check that two buyers' balances and histories stay separate.
- [testing.md](../../testing.md) names the test behind the headline, race, recovery, restart and isolation checks.
- Only tests, test helpers and docs changed, and no product code.

## How to try it myself
1. `./init.sh`
2. `pnpm test headline-race`: prints `headline race: 100 runs, 0 double credits`, in about 7 s.
3. `pnpm exec vitest run --project database race --reporter=verbose`: 5 tests pass.
4. `pnpm exec vitest run --project database isolation.db --reporter=verbose`: 3 tests pass.

## Bugs found
- None in the product: every new check passed on the unchanged code.

## Not tested, not finished, known limitations
- The restart and two-buyer checks run inside tests only, not against the running stack.
- With a safeguard broken, the headline check fails through a server error or an unprocessed event, and its line still says `0 double credits`, see [T17.md](T17.md).
- The temporary edits that show each new test can fail were made by the generator and not repeated by the evaluator.
- Only the T17 tests have longer time limits, so an older test can still time out on a slow machine.
