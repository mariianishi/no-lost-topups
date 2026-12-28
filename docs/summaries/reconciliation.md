# Reconciliation category

## What was built
- A run asks the operator about the top-ups that can still be credited, and credits what a webhook missed ([T12](T12.md)).
- A run starts by request, or by itself every 30 s while the switch is on ([T13](T13.md)).
- Recovered top-ups are tagged in the history, and each run lists what it recovered.
- A top-up is credited once, whichever of the webhook and the run comes first.

## How to try it myself
The steps of [T12](T12.md) for a run by request, and of [T13](T13.md) for the periodic one, after `./init.sh`.

## Bugs found
- None.

## Not tested, not finished, known limitations
- There is no button, switch or list on the page yet: that is T31.
- The repeated race between a late webhook and a run is T17.
  T12 tests it once, step by step.
- A `failed` top-up older than 24 hours stays failed even if the operator took the money, and nothing logs it.
- A run does not check `confirmed` top-ups.
- The list of runs cannot tell a running run from a failed one.
- No load was measured: that is T17 and T19.
