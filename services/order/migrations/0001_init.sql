-- Order service schema: orders, inbox, outbox

CREATE TABLE IF NOT EXISTS orders (
  id                  UUID PRIMARY KEY,
  checkout_id         UUID NOT NULL UNIQUE,
  user_id             UUID NOT NULL,
  status              TEXT NOT NULL CHECK (status IN ('payment_pending', 'payment_received', 'paid', 'failed', 'cancelled')),
  total_amount_cents  INT,
  currency            CHAR(3),
  items               JSONB,
  payment_id          UUID,
  paid_at             TIMESTAMPTZ,
  failure_reason      TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_orders_user_created ON orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

CREATE TABLE IF NOT EXISTS inbox_events (
  event_id      UUID PRIMARY KEY,
  event_type    TEXT NOT NULL,
  source        TEXT NOT NULL,
  partition_key TEXT NOT NULL,
  occurred_at   TIMESTAMPTZ NOT NULL,
  payload       JSONB NOT NULL,
  processed_at  TIMESTAMPTZ,
  error         TEXT
);

CREATE TABLE IF NOT EXISTS outbox_events (
  id         BIGSERIAL PRIMARY KEY,
  event_id   UUID NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  payload    JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at    TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_outbox_pending ON outbox_events(sent_at) WHERE sent_at IS NULL;
