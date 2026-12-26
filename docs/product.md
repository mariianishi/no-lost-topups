# Product

## Purpose
A demo store where a buyer tops up an internal balance and pays for orders from it.
The payment operator reports top-ups by webhook.
Webhooks can be late, lost, or arrive during a restart.
The service must detect and recover missed top-ups from the operator's own data.

## Core features
1. Top-up
   - Buyer enters an amount in USD and starts a payment.
   - Buyer sees the payment status.
   - While the request is in flight the button reads "Adding...", and a repeated click does not create a second top-up.
2. Webhook receiver
   - Receives signed operator notifications.
   - Reflects the result on the buyer's balance.
3. Reconciliation
   - Fetches operation data from the operator separately from webhooks.
   - Recovers missed top-ups.
   - Shows which operations were recovered.
   - Runs on a button and on a periodic job.
   - The periodic job can be switched off, so a check can be triggered at an exact moment during testing.
4. Pay from balance
   - Buyer selects an item and pays from the balance.
   - Buyer sees the result of the payment.
5. Operation history
   - Shows available balance.
   - Shows top-up and order states, including rejected ones.
   - Shows which operations changed the balance.

## Payment operator
A mock operator, see decisions/operator-and-reconciliation.md.
It offers both ways to get operation data:
- pushes webhooks to the store
- exposes a query endpoint the store can call

## Expected behavior
- Normal webhook delivery: a confirmed top-up is available without reconciliation.
- Missed or delayed webhook: reconciliation restores the operation from operator data.
- After reconciliation, recovered operations are identifiable.
- A late webhook for an already recovered top-up does not change the balance again.
- Concurrency check on one balance:
  - Balance is $100.
  - Two requests arrive at the same time to pay different orders of $80 each.
  - The first is accepted, the second is rejected for insufficient funds.
  - Verified by an automated test.

## Top-up statuses
- pending: not settled yet.
  No result is known (no webhook arrived, or the connection was lost), or the amount did not match the request.
- confirmed: operator confirmed, balance credited.
- failed: the payment operator explicitly refused to process the payment.

An unknown result is always pending, never failed.
A top-up that is failed, or pending with a reason (amount_mismatch, currency_mismatch, not_found), shows the reason in history.
A pending amount or currency mismatch needs manual review, and there is no review screen or review action.
See decisions/product.md.

## Shop and orders
Three fixed items: Headphones $80, Keyboard $80, Phone case $30.
Each payment creates a new order, so an item can be bought any number of times.
An order is paid in full from the balance, or rejected for insufficient funds.
Order statuses:
- paid: balance was debited.
- rejected: balance was too low, nothing was debited.

A repeated click on Pay (same request) does not create a second order.
While a payment is in progress, Pay shows "Paying..." and Pay and item selection are disabled, and they are enabled again after an error.
Add money stays enabled during a payment.
See decisions/data-integrity.md for how the request is protected against duplicates.

## User interface
One page, one demo buyer, no login.
The look and layout follow docs/design/README.md, with the screenshot in docs/design/laptop-dark.png.
The design labels the top-up section "Add money".
Where the design and this document differ, see "Differences from product.md" in docs/design/README.md.
Sections from top to bottom:
1. Balance.
2. Top-up form with live payment status.
3. Shop: three items, select one, then Pay, with the result shown.
4. History: one list of top-ups and orders, newest first.
   Each row shows its status, its effect on the balance (or none), and a recovered tag where it applies.
5. Reconciliation: run button, a switch to turn the periodic job on or off, and the list of recovered operations.
6. Mock operator panel (collapsible): scenario for new top-ups (webhook delivered, delayed, dropped, or payment failed), which stays until it is changed, and a delay length field.

## Constraints
- Money is stored as integer cents, currency is USD only.
- Balance never goes negative.
- Each operator operation changes the balance at most once.
- High load handling is required, and is done in a final optimization phase after all features work, see decisions/testing-and-delivery.md.
- Only what is listed in this document is in scope.

## Out of scope
- Refunds
- Partial payments
- Admin screens
- Login and multiple buyers in the UI
- Other currencies
- Cancelled or expired payment states
- Cancelling or editing orders
- Review or resolution actions for amount mismatches
