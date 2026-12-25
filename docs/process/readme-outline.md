# README outline

This is the approved outline of the README, and the `delivery` task follows it.
The text in angle brackets is a placeholder.
Fill a placeholder only after the app runs, with a command that was really run and its real output.
Keep the README short.

The example steps in section 3 are the planned main scenario.
Change them to match the app as it is built, and confirm them by following them.

````markdown
# No Lost Top-ups

A demo store: a buyer tops up a balance and pays for orders from it.
A mock payment operator sends webhooks, and reconciliation recovers the missed ones.

## 1. Start
Copy `.env.example` to `.env`: <command>. The file `.env` is ignored by git, and holds the real values.
<commands>
Environment variables: <table with name, default, and meaning, from .env.example>

## 2. Test data and reset
One demo buyer and three items: Headphones $80, Keyboard $80, Phone case $30.
Reset: <command>

## 3. Main scenario
1. Open <url>. The balance reads $0.00.
2. In the mock operator panel choose "dropped", then Add money $100.
3. The top-up stays pending.
   Press "Run reconciliation".
4. It is recovered: History shows "Recovered", and the balance is $100.
5. Pay Headphones ($80), then Keyboard ($80).
   The second is rejected for insufficient funds.

## 4. Tests
All tests: <command>. One test: <command>.
Headline check: a late webhook and reconciliation race on one top-up, repeated 100 times, credited once.
Command: <command>. Expected output: <summary line>.

## 5. Key decisions, checks and limitations
- The ledger is append-only, and the balance is its sum.
- The database enforces one credit per top-up and one debit per order.
- Webhooks are saved first and processed after.
  Reconciliation is the safety net.
- An unknown result is always pending, never failed.
- Checks: concurrency, recovery, the race checks, restart, idempotency, signatures.
- Limitations: see section 7.

## 6. Assumptions
- "Buyer selects an order": the task implies existing orders to choose from.
  We offer three fixed items instead, and each payment creates a new order.
  Reason: the demo can be repeated without a reset, and two $80 items support the concurrency check.
- One demo buyer, no login.
  USD only, amounts in integer cents.
- A mock operator, not Stripe, so a webhook can be dropped or delayed on demand.
- An amount or currency mismatch stays pending for manual review, and there is no review screen.
- A failed top-up can still be confirmed by reconciliation for 24 hours.
- Webhook retries are short (2, 10 and 30 seconds), so the demo shows recovery.
- The periodic job runs every 30 seconds, and its on/off switch lives in memory.
- <assumptions added during the work, from docs/decisions/>

## 7. Known limitations
- The reconciliation switch is held in memory, so with several API instances it affects only one.
- No refunds, no review screen, no other currencies.
- <load results and limits>

## 8. If something fails
<symptom, where to look, command: logs, the reconciliation run list, the webhook_event table, the operator panel>

## 9. Handoff to the next engineer
<written last, when the app runs successfully: how to reproduce the result and where to start>
````
