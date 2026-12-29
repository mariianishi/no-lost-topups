# Minor Findings, from T21 and T34

Part of [minor-findings.md](minor-findings.md).

From T21, sent by the session that ran the `delivery` loop, and not checked again:
- In the generator's load seeding (13:02:46Z), six credits hit the statement timeout on `update buyer set balance_cents`, were retried and credited.
  It did not happen again in the evaluator's load run.
- README wording: the first load row omits the $100 balance and the $30 item.
  The load check took 3.7 minutes against "about 3".
- README wording: whatever reaches the local ports can also add money, and `docker compose logs operator` prints about 42 MB after a load check.
- The command guard refuses `@`, so the evaluator cannot click or fill in by element in the browser.
- "Insufficient funds" stays under Pay after a later top-up raises the balance.
- `run-and-verify.md` no longer repeats the test and load commands that the README holds, so agents no longer load them through `AGENTS.md`.

From T34:
- At 1366 x 768, "Payment failed" and the Delay field of the Mock operator panel are below the fold, because the run list always takes its full height.
- Firefox on macOS will probably still hide the scrollbars until scrolling.
  Not tested.
- At the bottom of the History box, a few pixels of the next row show as a stray dot when no scrollbar is drawn.
- On a phone, the cut part of a long run line cannot be read, see `docs/decisions/product.md`.
