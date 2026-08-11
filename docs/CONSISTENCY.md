# Consistency guarantees

## What "consistent" means here

The system is **eventually consistent across services** (a checkout in
checkout-service may briefly show `created` while order-service has already
moved to `paid`) and **strongly consistent within a service** (each service's
own tables are updated transactionally). The design guarantees:

1. **No lost events** — producers write events to the outbox in the same
   transaction as the business change; the relay retries until the broker acks.
2. **No duplicate effects** — consumers dedupe on `eventId` (inbox) and on
   natural keys (`webhook_events` unique `(provider, event_id)`,
   `payments.checkout_id` unique, `orders.checkout_id` unique).
3. **No partial writes** — inbox row + business row + outbox row commit or roll
   back together.
4. **Convergent aggregates** — regardless of event arrival order, the order
   aggregate converges to the same final state (see `docs/OUT_OF_ORDER.md`).
5. **Money integrity** — integer-cents arithmetic, server-side pricing, amount
   drift detection on webhooks, non-regressing payment status.

## Failure windows

| Failure | What happens | Why it is safe |
|---|---|---|
| Crash after DB commit, before broker publish | Event sits in outbox; relay retries on restart | Outbox is the source of truth |
| Crash after publish, before inbox write | Consumer restarts, event is redelivered, inbox records it once | at-least-once + inbox dedup |
| Crash mid-consumer-transaction | Transaction rolls back; inbox row not processed; redelivery reprocesses | atomic txn |
| Duplicate webhook delivery | `UNIQUE(provider, event_id)` → second insert skipped | natural idempotency |
| Two events for one checkout in flight | `pg_advisory_xact_lock` serializes them; each reads fresh state | serializable per aggregate |
| Replay of a dead letter | Same `eventId` → inbox dedup skips if already applied | replay-safe |
| Consumer down | Messages stay queued (durable); no loss | broker durability |
| Payment succeeded then "failed" (late webhook) | `succeeded` is absorbing; late failure logged, ignored | payment finality |

## At-least-once vs exactly-once

RabbitMQ gives **at-least-once** delivery. The system delivers **exactly-once
processing effects** via the inbox, and **exactly-once publishing intent** via
the outbox. True end-to-end exactly-once (across broker + DB) is impossible in
general; the industry-standard composition used here is the accepted answer.

## Transaction inventory

| Transaction | Tables | Locks |
|---|---|---|
| Create checkout | `checkouts` + `outbox_events` + `idempotency_keys` | — |
| Process webhook | `webhook_events` + `payments` + `outbox_events` | unique constraint serializes dupes |
| Consume order event | `inbox_events` + `orders` + (`outbox_events`) | advisory lock on partitionKey |
| Consume payment event (checkout svc) | `inbox_events` + `checkouts` | advisory lock on partitionKey |
| Send notification | `inbox_events` + `notifications` | unique `source_event_id` |
| Capture dead letter | `dead_letters` (upsert) | unique `(event_id, queue)` |
| Replay dead letter | `dead_letters` + broker publish | `FOR UPDATE SKIP LOCKED` batch |

## Tuning knobs

- `OUTBOX_POLL_MS` — relay latency (default 300ms → sub-second propagation).
- Retry `backoffMs` per consumer — broker retry timing.
- `DLQ_MAX_RETRIES`, `DLQ_RETRY_BASE_MS` — dead-letter auto-retry budget.
- PostgreSQL synchronous_commit / replication settings for stricter durability
  in multi-node deployments.
