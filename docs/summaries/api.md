# API category

## What was built
- `POST /topups` saves a pending top-up and creates its payment at the operator ([T08](T08.md)).
- `POST /webhooks` takes signed events and credits a confirmed top-up exactly once ([T09](T09.md)).
- `POST /orders` pays for an item from the balance, or saves a rejected order ([T10](T10.md)).
- `GET /history` answers the balance and the top-ups and orders, a page at a time ([T11](T11.md)).

## How to try it myself
These steps expect empty demo data, which `pnpm run db:reset` gives.
It removes all demo data.

1. `./init.sh` ends with `Ready`.
2. `curl -H 'content-type: application/json' -d '{"amount_cents":5000,"idempotency_key":"my-topup-11"}' http://localhost:3000/topups` creates a $50 top-up, which is confirmed within a second.
3. `curl -H 'content-type: application/json' -d '{"catalog_item_id":"phone-case","idempotency_key":"my-order-3"}' http://localhost:3000/orders` pays $30.
4. `curl http://localhost:3000/history` shows a balance of 2000 and both operations.

More steps are in the task summaries.

## Bugs found
- A webhook whose processing transaction failed as a whole counted no attempt, and was tried forever.
  Fixed inside T09 by recording the attempt in a second transaction.
  Four tests in `apps/api/src/webhooks/__tests__/processor.db.test.ts` cover it.

## Not tested, not finished, known limitations
- A top-up whose webhook is lost stays `pending`: reconciliation (T12) is not built yet.
- So of the two ways to complete a top-up after a 503, only the webhook is built and tested.
- There is no web page yet (T30 and T31).
- The API needs no authentication, and `POST /topups` and `POST /orders` accept any `Content-Type`.
  A web page open on this machine could create top-ups and spend the demo balance.
- `POST /webhooks` does not limit the size of the body.
- A valid history cursor with characters such as `!!!!` appended is accepted, although a bad cursor should get 400.
- No load was measured: that is T17 and T19.
