import type { Pool } from 'pg';
import type { EventBus } from './bus';
import type { EventEnvelope } from './envelope';
import { env } from '../config';
import { logger } from '../logger';
import { getErrorMessage } from '../utils/errors';
import { parseEnvelope } from './envelope';

/**
 * Transactional Outbox pattern.
 *
 * A producer writes BOTH its business row and the event to publish into
 * `outbox_events` in the SAME database transaction. A poller then forwards
 * events to RabbitMQ and marks them `sent`. This gives reliable, exactly-once
 * publishing: the DB is the source of truth, the broker is the delivery
 * mechanism, and a crash between commit and publish loses nothing.
 *
 * Downstream consumers re-deduplicate with the inbox pattern (eventId PK).
 */
export class OutboxRelay {
  private running = false;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly pool: Pool,
    private readonly bus: EventBus,
    private readonly options: { pollMs?: number; batchSize?: number } = {}
  ) {}

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    logger.info('outbox relay started');
    await this.tick();
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
  }

  private async tick(): Promise<void> {
    if (!this.running) return;
    try {
      await this.flushOnce();
    } catch (err) {
      logger.error({ err: getErrorMessage(err) }, 'outbox relay tick failed');
    } finally {
      if (this.running) {
        this.timer = setTimeout(() => void this.tick(), this.options.pollMs ?? env.OUTBOX_POLL_MS);
      }
    }
  }

  async flushOnce(): Promise<number> {
    const client = await this.pool.connect();
    const batchSize = this.options.batchSize ?? 50;
    let published = 0;
    try {
      await client.query('BEGIN');
      // Lock the batch so concurrent relay instances (or restarts) don't double-publish.
      const { rows } = await client.query(
        `SELECT event_id, event_type, payload, created_at
           FROM outbox_events
          WHERE sent_at IS NULL
          ORDER BY id
          LIMIT $1
          FOR UPDATE SKIP LOCKED`,
        [batchSize]
      );

      for (const row of rows) {
        try {
          const envelope = parseEnvelope(row.payload);
          await this.bus.publish(envelope as EventEnvelope);
          await client.query('UPDATE outbox_events SET sent_at = now() WHERE event_id = $1', [row.event_id]);
          published += 1;
        } catch (err) {
          // Do not commit the sent_at update for this event; leave it for next tick.
          logger.warn({ eventId: row.event_id, eventType: row.event_type, err: getErrorMessage(err) }, 'outbox publish failed, will retry');
        }
      }

      await client.query('COMMIT');
      return published;
    } catch (err) {
      await client.query('ROLLBACK');
      logger.error({ err: getErrorMessage(err) }, 'outbox flush transaction failed');
      return 0;
    } finally {
      client.release();
    }
  }
}
