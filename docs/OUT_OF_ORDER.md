# Handling out-of-order events

RabbitMQ guarantees ordering **within** a queue (single consumer, `prefetch=1`),
but **nothing across queues**, and two different producers may publish to the
same queue at different wall-clock times. Concretely, the dangerous scenarios
for a checkout are:

1. `payment.completed` arrives **before** `checkout.created`
   (the gateway webhook races the outbox relay that forwards the checkout event).
2. A late/duplicate `payment.failed` arrives **after** `payment.completed`.
3. `checkout.created` arrives after the payment already failed.

## Defence layers

### Layer 1 — Inbox (dedup)
Every consumer records `eventId` in `inbox_events` (PK) inside the same
transaction that applies the change. A redelivery — or a genuinely re-issued
event — is skipped, so events are applied **exactly once** no matter how many
times the broker delivers them.

### Layer 2 — Per-aggregate serialization
Events of one checkout share `partitionKey = checkoutId`. Order-service takes
`pg_advisory_xact_lock(hashtextextended(partitionKey, 0))` inside the
processing transaction. Even if two events for the same checkout were somehow
in flight concurrently (multiple consumers, raised prefetch), they are applied
one at a time and each one re-reads the current aggregate state.

### Layer 3 — Convergent state machine
`services/order/src/state-machine.ts` is the real fix. It is **not** a
linear chain of allowed transitions; it is a function `f(current, event)` whose
result always moves the aggregate toward the same final state, regardless of
arrival order:

```
                     ┌──────────────┐
   checkout.created ─► payment_pending │── payment.completed ──► paid
                     └──────────────┘          ▲
                              ▲                │
        (no checkout yet)     │                │ (order created as
                     ┌──────────────┐          │  payment_received)
   payment.completed ► payment_received ───────┘
                     └──────────────┘── payment.failed ──► failed ──(checkout.created fills items)──► failed
                     payment.failed (no order) ─────────► failed (order.created as failed)
```

Key decisions:

- **payment.completed with no order** → create `payment_received` order
  (payment + user known, items unknown). It is *not* dropped — an out-of-order
  event is never lost.
- **checkout.created arriving later** on a `payment_received` order → fill the
  items/amount and promote to `paid` **without emitting a second order.created**
  (the order was already created).
- **payment.failed with no order** → create a `failed` order and emit
  `order.cancelled` so the customer is notified even though the cart data never
  arrived.
- **payment.failed on a `paid` order** → ignored with a log note (`paid` is
  absorbing). This is a classic webhook race: the success webhook won.
- **payment.completed on a `failed` order** → reconciled to `paid`
  (payment really did settle).

Because every transition is computed from the **current** row (re-read under
the advisory lock), the same state machine handles 1, 2, and 3 without special
casing in the consumer.

## Evidence

`state-machine.test.ts` locks these scenarios in:

- payment.completed → checkout.created (scenario 1)
- checkout.created → payment.completed (happy path)
- payment.failed on paid order → no regression (scenario 2)
- checkout.created after failed → items filled, still failed (scenario 3)
- failed → payment.completed → reconciled paid

`scripts/e2e.mjs` additionally publishes `payment.completed` straight to the
broker, waits, publishes `checkout.created`, and asserts the order converges to
`paid` with items — a true end-to-end out-of-order test.
