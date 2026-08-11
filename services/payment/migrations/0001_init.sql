-- Payment service schema: payments, webhook events (idempotency), outbox

CREATE TABLE IF NOT EXISTS payments (
  id                      UUID PRIMARY KEY,
  checkout_id             UUID NOT NULL,
  user_id                 UUID NOT NULL,
  amount_cents            INT NOT NULL CHECK (amount_cents >= 0),
  currency                CHAR(3) NOT NULL,
  status                  TEXT NOT NULL CHECK (status IN ('initiated', 'processing', 'succeeded', 'failed')),
  provider                TEXT NOT NULL,
  provider_transaction_id TEXT,
  failure_reason          TEXT,
  paid_at                 TIMESTAMPTZ,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_checkout ON payments(checkout_id);
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id);
CREATE INDEX IF NOT EXISTS idx_payments_provider_tx ON payments(provider, provider_transaction_id) WHERE provider_transaction_id IS NOT NULL;

-- Every raw webhook received is recorded once. provider_event_id is the natural
-- key the gateway assigns, which makes webhook delivery idempotent even if the
-- gateway retries the exact same event.
CREATE TABLE IF NOT EXISTS webhook_events (
  id                UUID PRIMARY KEY,
  provider          TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  event_type        TEXT NOT NULL,
  checkout_id       UUID,
  raw_payload       JSONB NOT NULL,
  signature_header  TEXT NOT NULL,
  received_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  status            TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'processed', 'failed')),
  processed_at      TIMESTAMPTZ,
  UNIQUE (provider, provider_event_id)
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
