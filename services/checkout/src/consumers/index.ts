import type { Pool } from 'pg';
import type { Redis } from 'ioredis';
import {
  acquireAggregateLock,
  EventBus,
  inboxMarkProcessed,
  inboxRegister,
  validateEventData,
  type EventEnvelope
} from '@commerce/shared';
import { CheckoutService } from '../services/checkout.service';

/**
 * The checkout service also keeps its own checkout status in sync with payment
 * outcomes (paid / failed), using the inbox pattern for exactly-once effects.
 */
export async function registerCheckoutConsumers(pool: Pool, redis: Redis, bus: EventBus): Promise<void> {
  const service = new CheckoutService(pool);

  await bus.consume(
    { queue: 'checkout.payment-events', routingKeys: ['payment.#'] },
    async (envelope: EventEnvelope) => {
      if (envelope.eventType !== 'payment.completed' && envelope.eventType !== 'payment.failed') return;

      const data = validateEventData(envelope.eventType, envelope.eventVersion, envelope.data) as {
        checkoutId: string;
      };
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const status = await inboxRegister(
          pool,
          client,
          envelope.eventId,
          envelope.eventType,
          envelope.source,
          envelope.partitionKey,
          envelope.occurredAt,
          JSON.stringify(envelope.data)
        );
        if (status === 'duplicate') {
          await client.query('COMMIT');
          return;
        }

        await acquireAggregateLock(client, envelope.partitionKey);
        const outcome = envelope.eventType === 'payment.completed' ? ('paid' as const) : ('failed' as const);
        const row = await service.applyPaymentOutcome(client, data.checkoutId, outcome);
        await inboxMarkProcessed(client, envelope.eventId);
        await client.query('COMMIT');

        if (row) {
          await redis.del(`co:${row.user_id}:${row.id}`);
        }
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    { maxAttempts: 3 }
  );
}
