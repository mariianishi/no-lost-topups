# Web category

## What was built
- The one-page app: balance, Add money, Shop and History ([T30](T30.md)).
- Aligned History rows for any amount ([T32](T32.md)).
- The Reconciliation and Mock operator sections, and the Recovered tag ([T31](T31.md)).
- A run list that keeps a limited height ([T33](T33.md)).
- History and the run list in boxes of a fixed height, one row for each run ([T34](T34.md)).
- `GET /catalog`, and the `recovered=true` filter of the list of runs.

## How to try it myself
`./init.sh`, open `http://localhost:5173/`, then the steps of [T30](T30.md), [T31](T31.md) and [T34](T34.md).
`pnpm run db:reset` first gives an empty demo, and removes all demo data.

## Bugs found
- A large amount pushed a History badge out of line: fixed in T32.
- A long run list pushed the Mock operator panel off the screen: fixed in T33.
- `pnpm test` failed on two slow runs, and it was not reproduced or fixed ([T32](T32.md)).

## Not tested, not finished, known limitations
- A run that takes more than 10 s shows "No answer from the store" although it goes on.
- History shows raw reason codes such as `not_found`.
- At phone width the header wraps awkwardly, and the Recovered tag wraps under the item name.
- There is no light theme, theme button or favicon.
- On a phone, the cut part of a long run line cannot be read.
- At 1366 x 768 the lower part of the Mock operator panel is below the fold.
- Checked in Chromium only.
- No load was measured: that is for the load tasks.
