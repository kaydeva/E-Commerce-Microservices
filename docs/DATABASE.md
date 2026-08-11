# Database design

## 1. Database-per-service

One PostgreSQL 16 instance hosts five logical databases, one per service.
In production each would be a separate cluster/instance; the layout is identical.

| Database | Owned by | Key tables |
|---|---|---|
| `checkout` | checkout-service | `catalog_items`, `checkouts`, `idempotency_keys`, `outbox_events`, `inbox_events` |
| `payment` | payment-service | `payments`, `webhook_events`, `outbox_events` |
| `order` | order-service | `orders`, `inbox_events`, `outbox_events` |
| `notification` | notification-service | `notifications`, `inbox_events` |
| `dlq` | dead-letter-service | `dead_letters`, `inbox_events` |

## 2. ERD (abbreviated)

```
catalog_items                      checkouts
───────────────                    ────────────────────────────
PK sku                             PK id
   name                            FK user_id            (indexed)
   unit_price_cents                FK idempotency_key    (partial unique)
   currency                         ... items jsonb, shipping_address jsonb,
   active                           status, totals, timestamps

idempotency_keys                   outbox_events
───────────────                    ─────────────────────
PK key                             PK id (bigserial)
FK user_id                  (idx)  UQ event_id
   method, path, request_hash      FK event_type
   response_status, body (jsonb)    payload jsonb
   expires_at                       sent_at (partial index WHERE sent_at IS NULL)

payments                           webhook_events
─────────                          ─────────────────────────────
PK id                              PK id
UQ checkout_id                     UQ (provider, provider_event_id)
FK user_id  (idx)                   provider, event_type, checkout_id,
   status, amount_cents, currency   raw_payload jsonb, signature_header,
   provider, provider_tx_id         status, received_at, processed_at

orders
──────
PK id
UQ checkout_id
FK user_id  (idx)
   status (idx), items jsonb, payment_id, paid_at, failure_reason,
   total_amount_cents, currency, created_at, updated_at

notifications                      dead_letters
─────────────                      ─────────────────────────────
PK id                              PK id
UQ source_event_id                 UQ (event_id, queue)
FK user_id (idx)                    event_type (idx), exchange, routing_key,
   channel, template, subject,      queue, payload jsonb, headers jsonb,
   body, status, error, sent_at     first/last_reason, attempts, status,
                                    next_run_at (idx), timestamps
```

## 3. Money

- The application never uses floating point for money: all arithmetic is on
  **integer cents** (`utils/money.ts`).
- DB columns are `INT` cents for internal tables (`amount_cents`) and
  `numeric(12,2)` for anything exposed to external systems. `pg` returns
  `numeric` as strings, which are converted deterministically with `toCents`.

## 4. Indexing strategy

| Table | Index | Why |
|---|---|---|
| `checkouts` | `(user_id, created_at DESC)` | list-my-checkouts |
| `checkouts` | `idempotency_key` partial unique | HTTP idempotency |
| `idempotency_keys` | `user_id` | lookup scope |
| `outbox_events` | `sent_at` partial (`WHERE sent_at IS NULL`) | relay polling |
| `payments` | `checkout_id` unique | one payment per checkout |
| `webhook_events` | `(provider, provider_event_id)` unique | webhook dedup |
| `orders` | `checkout_id` unique | state machine join |
| `orders` | `(user_id, created_at DESC)`, `status` | reads + dashboards |
| `inbox_events` | `event_id` PK | dedup |
| `dead_letters` | `(status, next_run_at)` | scheduler pickups |
| `dead_letters` | `event_type` | investigations |

## 5. Transaction strategy

All business writes are wrapped in short transactions with **advisory locks**
for cross-queue serialization:

- **Outbox txn** (producers): business row + outbox event commit together.
- **Inbox txn** (consumers): inbox row + business row + (any emitted outbox
  event) commit together.
- `pg_advisory_xact_lock(hashtextextended(partition_key, 0))` serializes events
  belonging to the same aggregate (checkout) even if several are in flight.
- Batch relays use `FOR UPDATE SKIP LOCKED` so multiple relay instances or
  restarts cannot double-publish the same outbox row.

## 6. Consistency rules

1. One **payment** per `checkout_id` (unique). Reconciliations never regress:
   `succeeded` is final.
2. One **order** per `checkout_id` (unique). The state machine is the only
   writer of `orders.status`.
3. Checkout totals are **computed server-side** from the catalog; client
   quantities cannot change unit prices.
4. Webhook amounts are compared against stored amounts; mismatches are logged
   as fraud indicators and the stored value wins.
5. `paid` is absorbing: neither a late `payment.failed` nor a duplicate
   `payment.completed` can move a paid order away from `paid`.
6. Exactly-once effect per event via `inbox_events.event_id` PK.
