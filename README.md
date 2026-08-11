# Event-Driven E-Commerce Backend (Microservices)

A complete, production-grade **event-driven e-commerce backend** for checkout, payment, and order flows built with Node.js/TypeScript, RabbitMQ, PostgreSQL, and Redis. It implements the patterns that real payment and commerce platforms rely on: **transactional outbox**, **inbox deduplication**, **exactly-once processing from at-least-once delivery**, **exponential-backoff retries**, **dead-letter queues**, **webhook signature verification**, **idempotency keys**, and a **convergent order state machine** that tolerates out-of-order events.

```
Client / SPA ──▶ Checkout Service ──┐
                                    │  events
Payment Gateway ─▶ Payment Service ─┼──▶ RabbitMQ ──▶ Order Service ──▶ Notification Service
                   (webhooks)       │     ▲              │
                                    │     │              └─▶ Order DB
                                   DLQ ◀──┘ (dead letters)
                            Dead-Letter Service (retry/replay)
```

---

## 1. Why these choices

| Decision | Choice | Rationale |
|---|---|---|
| Language | **Node.js + TypeScript** | Async I/O is a natural fit for event-driven, I/O-bound workloads (HTTP + broker + DB). Strong ecosystem (`amqplib`, `pg`, `ioredis`, `zod`) and compile-time safety for event contracts. |
| Broker | **RabbitMQ** | Native **Dead Letter Exchanges (DLX)** and per-queue **TTL** give us retry queues and dead-lettering out of the box — exactly what this spec needs. One consumer per queue with `prefetch=1` gives strict in-queue ordering with far less operational complexity than Kafka partitions. Kafka is the better choice when you need log replay and massive fan-out; RabbitMQ is the pragmatic choice for a workflow engine. |
| Database | **PostgreSQL** | ACID transactions are required for the outbox + inbox patterns. `numeric` for money, advisory locks for per-aggregate serialization, JSONB for flexible cart/item payloads. |
| Cache | **Redis** | Rate-limit counters, idempotency fast-paths, and checkout read caching. |
| Auth | **JWT (HS256)** | Stateless service-to-service + user auth. Upgrade path to RS256/EdDSA documented. |

---

## 2. Microservices

Each service is a self-contained package under `services/`, owns its **own database**, and talks to the rest of the system **only** through RabbitMQ and (for user requests) HTTP.

| Service | Port | Responsibility |
|---|---|---|
| `checkout-service` | 3001 | Validates cart against a server-side catalog, computes prices, stores checkout + idempotency keys, emits `checkout.created`. |
| `payment-service` | 3002 | Verifies gateway webhook signatures (HMAC), dedupes webhook events, upserts payments, emits `payment.completed` / `payment.failed`. |
| `order-service` | 3003 | Consumes checkout + payment events, runs a **convergent state machine**, writes the final order, emits `order.created` / `order.cancelled`. |
| `notification-service` | 3004 | Consumes events and sends email (console/SMTP) + records every notification. |
| `dead-letter-service` | 3005 | Consumes `dlq.all`, stores failures, schedules **exponential-backoff requeues**, exposes replay/inspection endpoints. |

There is also a `shared/` workspace package with the reusable event bus, outbox/inbox engines, DB helpers, security primitives, and event schemas.

---

## 3. Events

All messages share one envelope. This is what makes the system testable, traceable, and idempotent.

```json
{
  "eventId": "3f2b...-uuid",          // unique; consumer dedup key
  "eventType": "payment.completed",
  "eventVersion": 1,                   // schema version
  "source": "payment-service",
  "occurredAt": "2026-08-11T10:00:00.000Z",
  "correlationId": "<checkoutId>",     // traces the whole flow
  "causationId": "<parent eventId>",   // links cause -> effect
  "partitionKey": "<checkoutId>",      // per-aggregate ordering key
  "data": { ... }
}
```

| Event | Emitted by | Consumed by |
|---|---|---|
| `checkout.created` | checkout | order, notification |
| `payment.initiated` | payment | (future consumers) |
| `payment.completed` | payment | order, checkout, notification |
| `payment.failed` | payment | order, checkout, notification |
| `order.created` | order | notification |
| `order.cancelled` | order | notification |

Schemas are Zod-validated and versioned in `shared/src/events/contracts.ts`. Version mismatches dead-letter immediately (poison messages) so a human can upgrade the consumer.

---

## 4. Reliability patterns

### Transactional outbox
Producers never publish to RabbitMQ directly from the request handler. They write the business row **and** the event in one DB transaction (`outbox_events`); a poller forwards events to the broker and marks them `sent`. Crash between commit and publish loses nothing — the DB is the source of truth.

### Inbox (exactly-once effect)
Consumers record every received `eventId` in `inbox_events` (PK) **inside the same transaction** that applies the business change. RabbitMQ guarantees at-least-once delivery; the inbox turns it into exactly-once processing. Redeliveries collide on the PK and are skipped.

### Retries + Dead letters
Every consumer queue gets an automatic retry ladder (`1s → 5s → 30s`) implemented with RabbitMQ TTL queues, then dead-letters to `events.dlx` → `dlq.all`. The Dead-Letter Service records the failure and can requeue with its own exponential backoff, or a human can replay it via API.

### Out-of-order events
- **Within a queue**: ordering is strict (one consumer, `prefetch=1`).
- **Across queues** (e.g. `payment.completed` arriving before `checkout.created`): the order service's state machine is **convergent**. A payment that lands first creates a `payment_received` order that is later filled and marked `paid` when checkout data arrives. A late `payment.failed` never regresses a paid order. See `docs/OUT_OF_ORDER.md`.

### Idempotency
- **HTTP**: clients send `Idempotency-Key`; checkout returns the cached first response for identical retries and 409s on key reuse with a different payload.
- **Webhooks**: deduped on the gateway's own event id.
- **Events**: `eventId` dedup via the inbox.

---

## 5. Database design

Database-per-service on one PostgreSQL instance (`checkout`, `payment`, `order`, `notification`, `dlq`). Money is `INT` cents in the app and `numeric(12,2)` in the DB — never floats. Indexing and transaction strategy are documented in `docs/DATABASE.md`.

---

## 6. Security

- JWT auth (HS256, issuer/audience/expiry enforced, ownership checks on every resource).
- Webhook signature verification: HMAC-SHA256 over the **raw body** with timestamp tolerance and constant-time comparison.
- Zod validation on every request/event boundary; SQL is parameterized everywhere (no string interpolation of user input).
- Redis-based rate limiting, Helmet security headers, strict CORS allow-list, body-size limits.
- Secrets only via environment variables; `.env` is git-ignored; production guidance (Vault/Secrets Manager, TLS, RS256) in `docs/SECURITY.md`.
- Docker runs as a **non-root user** with `--read-only` file systems and healthchecks.

---

## 7. Quick start

Prerequisites: Docker + Docker Compose v2, Node.js ≥ 22 (for local dev / tests).

```bash
# 1. Start the full stack
cp .env.example .env        # edit secrets for real use
docker compose up --build -d

# 2. Wait for everything to be healthy
docker compose ps

# 3. Get an auth token for a test user
npm run token  -- user-00000000-0000-0000-0000-000000000001 ada@example.com

# 4. Run the end-to-end flow (checkout -> webhook -> order)
npm run e2e
```

The e2e script exercises the happy path, **duplicate webhook**, **out-of-order payment**, and **invalid-signature rejection** end to end.

### Local development (without Docker for the services)

```bash
npm install
# infra must be up: docker compose up -d postgres redis rabbitmq
npm run dev:checkout   # and each service in its own terminal
```

---

## 8. Testing

- **Unit tests** (`npm test`): money math, HMAC/constant-time compare, event envelope validation, order state machine (all out-of-order cases).
- **E2E** (`npm run e2e`): boots the full compose stack and asserts the complete business flow plus failure paths.
- Full strategy in `docs/TESTING.md`.

---

## 9. Project layout

```
├── shared/                  # reusable library (event bus, outbox, inbox, security, db)
├── services/
│   ├── checkout/            # catalog + cart validation, idempotency, checkout.created
│   ├── payment/             # webhooks, signature verification, payment.completed/failed
│   ├── order/               # state machine, inbox, final order
│   ├── notification/        # email/SMS templates
│   └── dead-letter/         # DLQ storage, retry scheduler, replay API
├── docker/postgres/init/    # creates per-service DBs + users
├── scripts/                 # mint-token, e2e
├── docs/                    # deep-dive documentation
└── docker-compose.yml
```

---

## 10. Documentation

| Topic | File |
|---|---|
| Architecture & data flow | `docs/ARCHITECTURE.md` |
| Event schema, versions, ordering | `docs/EVENTS.md` |
| Database schema, ERD, indexing, transactions | `docs/DATABASE.md` |
| Security hardening | `docs/SECURITY.md` |
| Out-of-order handling deep dive | `docs/OUT_OF_ORDER.md` |
| Consistency guarantees | `docs/CONSISTENCY.md` |
| Testing strategy | `docs/TESTING.md` |

---

## 11. Extending

- Add a service: copy any `services/*`, register it in the root `package.json` workspaces, add its database to the compose init script, subscribe to relevant routing keys.
- Add an event: extend `EVENT_TYPES` + the Zod schema registry in `shared/src/events/contracts.ts`, bump `eventVersion`, and deploy consumers that ignore unknown higher versions (or dead-letter them by policy).
- Scale a consumer horizontally: raise `prefetch` or run more instances and rely on the advisory locks + inbox for correctness (per-aggregate serialization is preserved via `pg_advisory_xact_lock`).
