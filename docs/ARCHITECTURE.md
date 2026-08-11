# Architecture

## System diagram

```
                        ┌─────────────────────────────────────────────────────────────┐
                        │                           RabbitMQ                          │
                        │    exchange: events (topic)   │   events.retry   │  events.dlx│
                        │                                                              │
   Client (SPA/mobile)  │     checkout.created ──────────► order.events               │
        │               │     payment.completed ─────────► order.events               │
        │  JWT + REST   │     payment.failed ────────────► order.events               │
        ▼               │     payment.# ─────────────────► checkout.payment-events    │
┌──────────────┐        │     payment.completed/failed ───► notification.events       │
│   checkout-  │────────┘     order.created/cancelled ─────► notification.events      │
│   service    │        ┌────────────────────────────────────────────────────────────┐
└──────┬───────┘        │  order.events.retry.N  (TTL 1s/5s/30s)  → back to events    │
       │  outbox        │  all queues → DLX → dlq.all                                 │
┌──────▼───────┐        └────────────────────────────────────────────────────────────┘
│   payment-   │──────────► payment webhook (HMAC-signed, from gateway)
│   service    │
└──────┬───────┘
       │  outbox
┌──────▼───────┐        ┌───────────────────────────┐
│   order-     │        │       PostgreSQL           │  database-per-service:
│   service    │        │  checkout │ payment │ order│  │ notification │ dlq
└──────┬───────┘        └───────────────────────────┘
       │  outbox
┌──────▼───────┐        ┌──────────────┐
│ notification-│        │     Redis     │  rate limits, idempotency fast-path,
│   service    │        │               │  checkout read cache
└──────────────┘        └──────────────┘
┌──────────────────┐
│  dead-letter-     │  consumes dlq.all, persists, schedules retries, replay API
│  service          │
└──────────────────┘
```

## Flow: a successful checkout

1. **Client** `POST /api/v1/checkouts` (JWT, `Idempotency-Key`) with cart items.
2. **checkout-service** validates the cart against its catalog, computes totals
   server-side (client can never set prices), writes the checkout row **and**
   enqueues `checkout.created` in the same DB transaction (transactional outbox).
3. The **outbox relay** forwards `checkout.created` to RabbitMQ.
4. **order-service** consumes it (inbox-deduped) and creates a `payment_pending` order.
5. **payment-service** creates a payment intent; the gateway later POSTs a
   webhook which payment-service verifies by HMAC over the raw body, dedupes on
   the gateway event id, and enqueues `payment.completed` via its outbox.
6. **order-service** moves the order to `paid`. **checkout-service** marks the
   checkout `paid`. **notification-service** sends the payment-received email.
7. The client reads the final order via `GET /api/v1/orders/:id`.

## Cross-cutting patterns

| Concern | Mechanism |
|---|---|
| Reliable publishing | Transactional **outbox** (`outbox_events` + relay) |
| Exactly-once processing | **Inbox** (`inbox_events`, PK = `eventId`) |
| Retries | Broker retry ladder (TTL queues, 1s → 5s → 30s) |
| Dead letters | DLX → `dlq.all` → dead-letter-service (persist, backoff, replay) |
| Out-of-order safety | Convergent order state machine + per-aggregate advisory locks |
| Idempotency (HTTP) | `Idempotency-Key` → cached response / 409 on key reuse |
| AuthN / AuthZ | JWT (HS256) + ownership checks on every resource |
| Secrets | Environment variables only; compose fails fast when missing |

## Service boundaries

Each service owns its schema and only touches its own database. The only
coupling is the **event contracts** in `shared/src/events/contracts.ts`, which
are versioned and Zod-validated on both sides (publish-time and consume-time).

## Scaling

- **Consumers**: a queue's messages are ordered by the single consumer +
  `prefetch=1`. To scale a consumer horizontally, either shard by routing key or
  raise `prefetch` (per-aggregate safety is preserved by `pg_advisory_xact_lock`).
- **Producers**: stateless HTTP; the outbox relay can be scaled with
  `FOR UPDATE SKIP LOCKED` batch claims.
- **Broker**: the three topic exchanges and TTL queues scale to thousands of
  events/sec on a single node; move to a RabbitMQ cluster for HA.
