# Events

## 1. Envelope

Every message on the broker has this shape. It is created by
`createEnvelope()` and validated by `parseEnvelope()` on consumption.

```json
{
  "eventId": "3f2b60c0-...-uuid",      // unique; consumer dedup key (inbox PK)
  "eventType": "payment.completed",     // one of the registered types
  "eventVersion": 1,                    // schema version of `data`
  "source": "payment-service",          // producing service
  "occurredAt": "2026-08-11T10:00:00.000Z",
  "correlationId": "<checkoutId>",      // stable across the whole flow
  "causationId": "<parent eventId>",    // direct cause of this event (empty for roots)
  "partitionKey": "<checkoutId>",       // ordering/idempotency scope per aggregate
  "data": { /* versioned payload */ }
}
```

## 2. Event catalog

| Event | Version | Emitted by | Consumed by | Meaning |
|---|---|---|---|---|
| `checkout.created` | 1 | checkout | order, notification | A cart was validated and turned into a checkout |
| `payment.initiated` | 1 | payment | — (future) | A payment intent was created |
| `payment.completed` | 1 | payment | order, checkout, notification | The gateway confirmed settlement |
| `payment.failed` | 1 | payment | order, checkout, notification | The gateway reported failure |
| `order.created` | 1 | order | notification | Order aggregate created (status may be `payment_pending` or `payment_received`) |
| `order.cancelled` | 1 | order | notification | Order moved to failed/cancelled |
| `notification.sent` | 1 | (reserved) | — | Delivery audit trail |

Routing keys equal the event type; consumers subscribe with exact keys
(`checkout.created`) or a wildcard (`payment.#`).

## 3. Versioning strategy

- `eventVersion` is a positive integer embedded in the envelope.
- The **schema registry** lives in `shared/src/events/contracts.ts` as a map
  `eventType -> array of Zod schemas` (index = version). It is the single source
  of truth for both producers and consumers.
- **Publish path** (`serializeEnvelope`) validates `data` against the registered
  schema — a buggy producer cannot emit a malformed event.
- **Consume path** (`validateEventData`) validates against the schema registered
  for the declared version.
- A **future version** (consumer knows only v1, message is v2) is treated as a
  poison message and dead-lettered, so an operator upgrades consumers rather
  than silently misreading data.
- **Non-breaking additions** (new optional field) bump the version and keep the
  previous schema in the array so old messages still parse.
- **Breaking changes** (renamed field, semantic change) are published under a
  new routing key/type and old consumers are retired via the event catalog.

## 4. Idempotency

- **Event idempotency**: RabbitMQ guarantees at-least-once delivery. Every
  consumer records `eventId` in its `inbox_events` table (PK) **in the same
  transaction** as the business change. Redeliveries are skipped →
  exactly-once processing effects.
- **HTTP idempotency**: `POST /checkouts` supports the `Idempotency-Key` header.
  A repeated request with the same key and identical body returns the cached
  first response; the same key with a different body returns `409`.
- **Webhook idempotency**: deduplicated on the gateway's own `evt_...` id
  (`UNIQUE(provider, provider_event_id)`).

## 5. Ordering guarantees

- **Within a queue**: strict FIFO (one consumer, `prefetch=1`).
- **Across queues**: none guaranteed by the broker. Consumers must be
  order-tolerant — see `docs/OUT_OF_ORDER.md`.
- **Per aggregate**: all events of one checkout share `partitionKey`, and
  order-service serializes them with `pg_advisory_xact_lock(hashtextextended(partitionKey))`
  so the aggregate converges to a consistent state regardless of arrival order.

## 6. Retry strategy

| Layer | Mechanism | Timing |
|---|---|---|
| Broker | TTL retry queues `queue~rk.retry.1/2/3` | 1s, 5s, 30s |
| Consumer | one queue, one consumer, prefetch 1 | — |
| DLQ | dead-letter-service scheduler (exponential backoff) | base 10s × 2^attempt, capped 1h |
| Manual | `POST /api/v1/dlq/:id/replay` | on demand |

Attempts are tracked in the `x-retry-count` header; when it reaches the max,
the consumer `nack`s without requeue, which dead-letters the message to
`events.dlx` → `dlq.all`.

## 7. Dead-letter strategy

- `dlq.all` is consumed by dead-letter-service, which persists every entry
  (`UNIQUE(event_id, queue)`), increments a cycle counter, and auto-replays with
  exponential backoff until `DLQ_MAX_RETRIES` cycles are exhausted.
- Entries past the limit are marked `discarded` but remain inspectable.
- Operations can inspect, replay, or discard through the admin API.
- Poison messages (unparseable JSON / unknown event type) are dead-lettered
  immediately at the broker layer — retrying them is pointless.
