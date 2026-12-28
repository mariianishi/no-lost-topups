-- A ledger entry has the buyer and the amount of its top-up or order, and only a confirmed top-up
-- or a paid order has one. The two composite keys also refuse a later change of those columns in a
-- top-up or order that has an entry.

-- What the entry of an order holds: a payment is negative.
ALTER TABLE "order"
  ADD COLUMN debit_cents integer GENERATED ALWAYS AS (-amount_cents) STORED;

-- The status that the top-up or order of an entry must have. Never empty, because a foreign key
-- with an empty column is not checked.
ALTER TABLE ledger_entry
  ADD COLUMN cause_status text GENERATED ALWAYS AS (
    CASE kind WHEN 'topup' THEN 'confirmed' ELSE 'paid' END
  ) STORED;

ALTER TABLE topup
  ADD CONSTRAINT topup_ledger_match_key UNIQUE (id, buyer_id, amount_cents, status);

ALTER TABLE "order"
  ADD CONSTRAINT order_ledger_match_key UNIQUE (id, buyer_id, debit_cents, status);

-- A payment entry has no topup_id and a top-up entry no order_id, so each entry is held to one key.
ALTER TABLE ledger_entry
  ADD CONSTRAINT ledger_entry_topup_match_fkey
    FOREIGN KEY (topup_id, buyer_id, amount_cents, cause_status)
    REFERENCES topup (id, buyer_id, amount_cents, status),
  ADD CONSTRAINT ledger_entry_order_match_fkey
    FOREIGN KEY (order_id, buyer_id, amount_cents, cause_status)
    REFERENCES "order" (id, buyer_id, debit_cents, status);
