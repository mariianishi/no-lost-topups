# Product decisions

## 2026-12-23 Single demo buyer
Decision: one hardcoded buyer in the UI, no login.
Why: the task does not require several buyers, and login and sessions would add scope with no effect on the behavior being demonstrated.
Notes:
- The data model keeps buyer_id.
- One automated test with two buyers proves balances and history are isolated.

Rejected: multiple buyers with login.

## 2026-12-23 One-page shop
Decision: the whole product is a single page: balance, top-up, shop, history, reconciliation, mock panel.
Why: the demo shows the whole flow without navigation.
Rejected: multiple screens.

## Updated 2026-12-26: UI follows the design mockup
Decision: the UI replicates the provided design (dark theme laptop layout, IBM Plex Sans, section colors, status badges), documented in docs/design/README.md.
Why: the design already covers every section and state of the page, so we build to it instead of designing again.
Notes:
- The exported mockup is a reference only.
  We take its values (colors, sizes, spacing) and build Vue components.
- Five differences from product.md are listed in docs/design/README.md, and each is decided there.
- The theme toggle is not built, and the UI has only the dark theme.
- The three-step hint in the header is kept.

Rejected: reusing the exported markup (it runs on the design tool's own component runtime, not on Vue), designing the UI from scratch.

## 2026-12-24 Add money stays enabled while paying
Decision: the Add money button is not blocked while a payment is in progress.
Why: a credit can only increase the balance, so it cannot break the funds check of a running payment.
Blocking it would only slow the buyer down.
Rejected: disabling the whole page during a payment.

## Updated 2026-12-26: Fixed catalog, repeatable orders
Decision: three fixed items (Headphones $80, Keyboard $80, Phone case $30), and each payment creates a new order.
Why: the buyer can repeat the demo indefinitely with no reset, and the two $80 items support the concurrency check.
Notes:
- The UI has no reset button.
- A documented reset command for the demo data is part of the project, for reviewers and engineers who want a clean state.

Rejected: one-time seeded orders (they run out), buyer-created items (not required), a reset button in the UI (unneeded when items never run out).

## 2026-12-23 Order statuses: paid, rejected
Decision: an order is created at payment and ends as paid or rejected, and all orders, including rejected, stay in history.
Why: payment from balance is one transaction that resolves immediately, so a pending state would never be visible.
History must show every operation and its effect.
Rejected: a pending order status, recording only successful orders.

## Updated 2026-12-24: Top-up statuses: pending, confirmed, failed
Decision: three statuses only.
Meaning:
- pending: we cannot settle the top-up yet.
  No result is known (the webhook did not arrive or the connection was lost), the operator has no record of it, or a result arrived that we cannot accept (the amount or currency does not match the request).
- confirmed: the operator confirmed the payment and the balance was credited.
- failed: the payment operator explicitly refused to process the payment.
  Nothing was credited.

An unknown result is always pending, never failed.
Failed is set only when the operator explicitly reports a decline.
A missing webhook, a lost connection, an unreachable operator, an unreadable payload, a payment the operator does not know, or an amount or currency that does not match all leave the top-up pending.
The top-up stores a status_reason that says why it is failed or stuck: operator_declined (failed), or amount_mismatch, currency_mismatch, or not_found (pending).
History shows the reason on the row.
A pending top-up can become confirmed or failed later, by a webhook or by reconciliation.
A pending top-up with a reason is checked again on every reconciliation run, and becomes confirmed if the operator's data then matches the request.
A failed top-up can still become confirmed if reconciliation finds that the operator says succeeded, within 24 hours of the top-up being created, and a confirmed top-up never changes.
See operator-and-reconciliation.md.
Why: enough to describe every outcome the task needs.
A mismatch is not a decline, and the money may have been taken, so the top-up stays visible as pending with its reason and needs manual review.
A not_found top-up is also kept pending, because without an expired status there is no safe way to close it.
No review screen or review action is built, because admin screens and resolution actions are out of scope.
The reason shown in history and the log line are how a person finds these top-ups.
Rejected: cancelled and expired (not required), failed for an amount mismatch (the operator did not decline, and the money may have been taken), a separate status for amount mismatch (the reason field already says why).

## Updated 2026-12-29: How the shop page behaves
Decision:
- History and the balance are read again every 2 s, over all the rows shown.
- A request times out after 10 s.
  Nothing is sent again by itself, except after a reload.
  The next click or a reload uses the same idempotency key, and another amount or item starts a new one.
- The second click of a double click is ignored, also after the first answer has arrived.
- The amount is a text field with a decimal keyboard, prefilled with `50.00`, with a dot only, up to $21474836.47.
- The messages are "The payment operator did not answer. Press Add money to try again.", "No answer from the store. Press Pay to try again." and "Enter an amount like 50.00, up to $21474836.47".
- Add money with no answer says "No answer from the store. Press Add money to try again.", and a refused request says "The store refused the request. Press Add money to try again.", or "Press Pay".
- A shop or history that cannot load says "Cannot load the shop. Trying again." or "Cannot load the history. Trying again.".
- The shop items are read once, and Enter in the amount field adds money.
- Headphones is selected at the start, although the screenshot shows Keyboard.
- The balance reads "-" until it is first read.
- The latest top-up is the newest one among the rows shown, so it can drop out after 20 newer orders until "Load more".
- Money has no thousands separator, and time is the local `HH:MM`.
- The heading and the tab title are "Demo store".

Why: a repeated click or a lost answer must never pay or top up twice, and the page shows only what the store answered.
Rejected: automatic retries, pushing updates from the server.

## 2026-12-29 How the reconciliation and operator sections behave
Decision:
- The reconciliation section lists the 20 newest runs that recovered something, with no "Load more".
  A line reads "Run at HH:MM, 1 recovered: Top-up $50.00", with the start time of the run.
  A run made with the button that recovers nothing shows "Run at HH:MM, nothing to recover", and empty periodic runs are not shown.
  With none, the list reads "No recovered top-ups yet".
- The run button reads "Running..." while it waits.
  It fails with "A run is already in progress", "The payment operator did not answer" or "No answer from the store", each followed by ". Press Run reconciliation to try again.".
- The label of the periodic switch takes its seconds from `interval_ms`, and the switch is read again every 2 s.
  A failed change says "Cannot change the schedule. Try again.".
- The mock operator panel is open at the start, which is not remembered, and reads the operator again every 2 s.
  A failed change says "Cannot reach the mock operator. Choose again.".
- The delay is whole seconds from 0 to 3600, sent on Enter or on leaving the field.
  Another value says "Enter a delay from 0 to 3600 whole seconds".
- A failed read says "Cannot load the schedule. Trying again.", "Cannot load the runs. Trying again." or "Cannot reach the mock operator. Trying again.".
- The run list has a fixed height of about five runs, see "2026-12-29 Fixed boxes for History and the run list", so the mock operator panel stays in view.
  A screen reader names the list "Recovered runs".
- Only the latest run of the button that recovered nothing is shown, and a reload drops it.
- The switch and the controls of the panel cannot be used before their first read.
- A choice in the panel shows only after the operator answers it, and a failed change of the delay puts the operator's value back.
- Picking a scenario also sends a valid delay that is typed.
- The delay field is 44 px high, not the 36 px of the design.
- Failure messages are alerts, so a screen reader announces them.

Why: the page shows what the store and the operator answered, and a list of recovered operations must not fill up with empty periodic runs.
Known limitation: a run that takes longer than the 10 s request timeout shows "No answer from the store" although it goes on, and what it recovers appears in the list later.
Rejected: showing every run, a longer timeout for the run button alone.

## 2026-12-29 Fixed boxes for History and the run list
Decision:
- The History rows, "Load more", "No older operations", the empty text and the load failure are in a box 480px high.
  A screen reader names the box "Operations", and the keyboard can reach and scroll it.
- The list of runs is in a box 210px high, with or without runs.
- Each box scrolls up and down with a scrollbar that stays visible, and neither box ever scrolls sideways.
- Each run is one row.
  A line too long for its row ends in "…", and shows in full on hover.
- The right column is 340px, so that a usual line with one top-up, such as $50.00, shows in full.
  A line with a much larger amount can be cut.

Why: the page keeps its size however long the history and the runs get.
Known limitation: a phone has no hover, so the cut part of a long run line cannot be read there.
Rejected: a sideways scrollbar, wrapping a run onto several lines.
