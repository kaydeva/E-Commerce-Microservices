import type { Pool } from 'pg';
import { env, EventBus, logger, uuid, type EventEnvelope } from '@commerce/shared';
import { deadLetterRepository as repo } from '../repositories/dead-letter.repo';
import { DqlRetryScheduler } from '../services/retry-scheduler';

/**
 * Consumes every dead-lettered event from `dlq.all`, records it, and hands it
 * to the retry scheduler. Messages that arrive here have already exhausted the
 * consumer-side retry ladder (3 attempts with exponential backoff).
 */
export async function registerDeadLetterConsumer(pool: Pool, bus: EventBus, scheduler: DqlRetryScheduler): Promise<void> {
  await bus.consumeRaw(
    'dlq.all',
    async (envelope: EventEnvelope, msg) => {
      const headers = (msg.properties.headers ?? {}) as Record<string, unknown>;
      const reason = typeof headers['x-error'] === 'string' ? headers['x-error'] : 'unknown consumer error';

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await repo.upsert(client, {
          id: uuid(),
          eventId: envelope.eventId,
          eventType: envelope.eventType,
          exchange: 'events',
          routingKey: envelope.eventType,
          queue: 'dlq.all',
          payload: envelope,
          headers,
          reason,
          maxRetries: env.DLQ_MAX_RETRIES
        });
        await client.query('COMMIT');
        logger.error(
          { eventId: envelope.eventId, eventType: envelope.eventType, reason },
          'dead letter recorded'
        );
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    { prefetch: 1 }
  );
}
