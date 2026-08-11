import type { Pool } from 'pg';
import {
  acquireAggregateLock,
  createEnvelope,
  EventBus,
  inboxMarkProcessed,
  inboxRegister,
  logger,
  validateEventData,
  type EventEnvelope
} from '@commerce/shared';
import { orderRepository as repo } from '../repositories/order.repo';
import { orderStateMachine, type OrderEventData } from '../state-machine';

const HANDLED_EVENT_TYPES = ['checkout.created', 'payment.completed', 'payment.failed'] as const;

/**
 * Order consumer.
 *
 * Guarantees:
 *  - Exactly-once effect: inbox (eventId PK) deduplicates at-least-once delivery.
 *  - Atomicity: inbox row, order write and outbox event commit in ONE transaction.
 *  - Serialization: advisory lock on the checkout/partition key prevents two
 *    events for the same aggregate from being applied concurrently.
 *  - Convergence: the state machine tolerates out-of-order arrivals.
 */
export async function registerOrderConsumers(pool: Pool, bus: EventBus): Promise<void> {
  await bus.consume(
    { queue: 'order.events', routingKeys: ['checkout.created', 'payment.completed', 'payment.failed'] },
    (envelope) => handleOrderEvent(pool, envelope),
    { maxAttempts: 3, backoffMs: [1_000, 5_000, 30_000] }
  );
}

async function handleOrderEvent(pool: Pool, envelope: EventEnvelope): Promise<void> {
  if (!(HANDLED_EVENT_TYPES as readonly string[]).includes(envelope.eventType)) return;

  const data = validateEventData(envelope.eventType, envelope.eventVersion, envelope.data) as OrderEventData;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const inboxResult = await inboxRegister(
      pool,
      client,
      envelope.eventId,
      envelope.eventType,
      envelope.source,
      envelope.partitionKey,
      envelope.occurredAt,
      JSON.stringify(envelope)
    );
    if (inboxResult === 'duplicate') {
      await client.query('COMMIT');
      return;
    }

    await acquireAggregateLock(client, envelope.partitionKey);

    const current = await repo.findByCheckout(client, envelope.partitionKey);
    const decision = orderStateMachine(current, envelope.eventType, data);

    if (decision.action !== 'ignore') {
      if (decision.action === 'create') {
        await repo.insert(client, {
          id: decision.order.id,
          checkoutId: decision.order.checkoutId,
          userId: decision.order.userId,
          status: decision.order.status,
          totalAmountCents: decision.order.totalAmountCents,
          currency: decision.order.currency,
          items: decision.order.items,
          paymentId: decision.order.paymentId,
          paidAt: decision.order.paidAt,
          failureReason: decision.order.failureReason
        });
      } else {
        await repo.update(client, decision.orderId, decision.fields as Record<string, unknown>);
      }

      if (decision.emit) {
        const emitted = createEnvelope({
          eventType: decision.emit.eventType,
          partitionKey: envelope.partitionKey,
          correlationId: envelope.correlationId,
          causationId: envelope.eventId,
          source: 'order-service',
          data: decision.emit.data as never
        });
        await repo.insertOutboxEvent(client, {
          eventId: emitted.eventId,
          eventType: emitted.eventType,
          payload: JSON.stringify(emitted)
        });
        logger.info(
          { eventId: emitted.eventId, eventType: emitted.eventType, checkoutId: envelope.partitionKey },
          'order event enqueued'
        );
      }

      if (decision.note) {
        logger.info(
          { checkoutId: envelope.partitionKey, note: decision.note },
          'order state machine note'
        );
      }
    }

    await inboxMarkProcessed(client, envelope.eventId);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
