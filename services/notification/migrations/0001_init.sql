-- Notification service schema: notifications + inbox

CREATE TABLE IF NOT EXISTS notifications (
  id                UUID PRIMARY KEY,
  user_id           UUID NOT NULL,
  channel           TEXT NOT NULL CHECK (channel IN ('email', 'sms')),
  template          TEXT NOT NULL,
  subject           TEXT,
  body              TEXT,
  status            TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'failed')),
  payload           JSONB NOT NULL,
  source_event_id   UUID NOT NULL UNIQUE,
  error             TEXT,
  sent_at           TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);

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
