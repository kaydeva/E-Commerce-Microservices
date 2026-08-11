-- Dead-letter service schema: every failed event is recorded for inspection,
-- retry scheduling and replay.

CREATE TABLE IF NOT EXISTS dead_letters (
  id               UUID PRIMARY KEY,
  event_id         UUID NOT NULL,
  event_type       TEXT NOT NULL,
  exchange         TEXT NOT NULL,
  routing_key      TEXT NOT NULL,
  queue            TEXT NOT NULL,
  payload          JSONB NOT NULL,
  headers          JSONB NOT NULL,
  first_reason     TEXT NOT NULL,
  last_reason      TEXT NOT NULL,
  attempts         INT NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'scheduled', 'replaying', 'resolved', 'discarded')),
  next_run_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (event_id, queue)
);

CREATE INDEX IF NOT EXISTS idx_dlq_status ON dead_letters(status, next_run_at);
CREATE INDEX IF NOT EXISTS idx_dlq_event_type ON dead_letters(event_type);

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
