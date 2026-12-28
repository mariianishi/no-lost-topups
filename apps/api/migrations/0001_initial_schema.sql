-- The data model of docs/architecture.md. Money is integer cents in USD.

-- No balance column: the balance is the sum of the ledger entries.
CREATE TABLE buyer (
  id integer PRIMARY KEY
);

CREATE TABLE catalog_item (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  price_cents integer NOT NULL CHECK (price_cents > 0)
);

CREATE TABLE topup (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_id integer NOT NULL REFERENCES buyer (id),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'failed')),
  status_reason text CHECK (
    status_reason IN ('operator_declined', 'amount_mismatch', 'currency_mismatch', 'not_found')
  ),
  -- Empty until the operator creates the payment.
  operator_operation_id text UNIQUE,
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX topup_status_idx ON topup (status);
CREATE INDEX topup_history_idx ON topup (buyer_id, created_at);

CREATE TABLE "order" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_id integer NOT NULL REFERENCES buyer (id),
  catalog_item_id text NOT NULL REFERENCES catalog_item (id),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  status text NOT NULL CHECK (status IN ('paid', 'rejected')),
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX order_history_idx ON "order" (buyer_id, created_at);

CREATE TABLE reconciliation_run (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  trigger text NOT NULL CHECK (trigger IN ('manual', 'periodic')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  recovered_count integer NOT NULL DEFAULT 0 CHECK (recovered_count >= 0)
);

CREATE TABLE ledger_entry (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  buyer_id integer NOT NULL REFERENCES buyer (id),
  kind text NOT NULL CHECK (kind IN ('topup', 'order_payment')),
  amount_cents integer NOT NULL,
  -- Unique, so a top-up is credited once and an order is debited once.
  topup_id uuid UNIQUE REFERENCES topup (id),
  order_id uuid UNIQUE REFERENCES "order" (id),
  source text CHECK (source IN ('webhook', 'reconciliation')),
  reconciliation_run_id bigint REFERENCES reconciliation_run (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ledger_entry_cause_check CHECK (
    (kind = 'topup' AND amount_cents > 0 AND topup_id IS NOT NULL AND order_id IS NULL)
    OR (kind = 'order_payment' AND amount_cents < 0 AND order_id IS NOT NULL AND topup_id IS NULL)
  ),
  -- A credit says how we learned of it, and a recovered one also says which run found it.
  CONSTRAINT ledger_entry_origin_check CHECK (
    (kind = 'topup') = (source IS NOT NULL)
    AND (source IS NOT DISTINCT FROM 'reconciliation') = (reconciliation_run_id IS NOT NULL)
  )
);

CREATE INDEX ledger_entry_buyer_idx ON ledger_entry (buyer_id);

CREATE TABLE webhook_event (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id text NOT NULL UNIQUE,
  operator_operation_id text,
  received_at timestamptz NOT NULL DEFAULT now(),
  -- The body as received, which may not be readable JSON.
  payload text NOT NULL,
  processing_state text NOT NULL DEFAULT 'pending' CHECK (
    processing_state IN ('pending', 'processed', 'invalid', 'stuck')
  ),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error text,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);

CREATE INDEX webhook_event_due_idx ON webhook_event (processing_state, next_attempt_at);
