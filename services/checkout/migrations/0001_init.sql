-- Checkout service schema: catalog, checkouts, idempotency keys, outbox, inbox

CREATE TABLE IF NOT EXISTS catalog_items (
  sku              TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  unit_price_cents INT  NOT NULL CHECK (unit_price_cents >= 0),
  currency         CHAR(3) NOT NULL,
  active           BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS checkouts (
  id                  UUID PRIMARY KEY,
  user_id             UUID NOT NULL,
  currency            CHAR(3) NOT NULL,
  total_amount_cents  INT NOT NULL CHECK (total_amount_cents >= 0),
  status              TEXT NOT NULL CHECK (status IN ('created', 'payment_pending', 'paid', 'failed', 'expired', 'cancelled')),
  items               JSONB NOT NULL,
  shipping_address    JSONB NOT NULL,
  idempotency_key     TEXT,
  expires_at          TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_checkouts_user_created ON checkouts(user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_checkouts_idempotency_key
  ON checkouts(idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS idempotency_keys (
  key             TEXT PRIMARY KEY,
  user_id         UUID NOT NULL,
  method          TEXT NOT NULL,
  path            TEXT NOT NULL,
  request_hash    TEXT NOT NULL,
  response_status INT NOT NULL,
  response_body   JSONB NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at      TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_idempotency_user ON idempotency_keys(user_id);

CREATE TABLE IF NOT EXISTS outbox_events (
  id         BIGSERIAL PRIMARY KEY,
  event_id   UUID NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  payload    JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at    TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_outbox_pending ON outbox_events(sent_at) WHERE sent_at IS NULL;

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

INSERT INTO catalog_items (sku, name, unit_price_cents, currency) VALUES
  ('SKU-LAPTOP-001', 'MacBook Pro 14"', 199900, 'USD'),
  ('SKU-PHONE-001',  'iPhone 15 Pro',   99900, 'USD'),
  ('SKU-HEADPHONES-001', 'Sony WH-1000XM5', 39900, 'USD'),
  ('SKU-TSHIRT-001', 'Organic Cotton Tee', 2900, 'USD'),
  ('SKU-MUG-001',    'Ceramic Coffee Mug', 1500, 'USD')
ON CONFLICT (sku) DO NOTHING;
