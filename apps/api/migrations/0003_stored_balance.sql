-- The balance of a buyer beside the ledger: a copy of what their entries add up to. From here on
-- appendLedgerEntry keeps it, in the transaction of the entry.

-- No entry is added between the reading of the rows that exist and the commit, which would be
-- missing from the column.
LOCK TABLE ledger_entry IN SHARE MODE;

ALTER TABLE buyer ADD COLUMN balance_cents bigint NOT NULL DEFAULT 0;

UPDATE buyer
SET balance_cents = entries.total
FROM (SELECT buyer_id, sum(amount_cents) AS total FROM ledger_entry GROUP BY buyer_id) AS entries
WHERE buyer.id = entries.buyer_id;
