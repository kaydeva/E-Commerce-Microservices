import type { Pool, PoolClient } from 'pg';
import { env, EventBus, logger, parseEnvelope } from '@commerce/shared';
import { deadLetterRepository as repo, type DeadLetterRow } from '../repositories/dead-letter.repo';

/**
 * Replays dead-lettered events back to the main `events` exchange with
 * exponential backoff. Each DLQ capture is one "cycle"; once a message has
 * been captured more than `DLQ_MAX_RETRIES` times it is discarded (but remains
 * inspectable and manually replayable through the API).
 */
export class DqlRetryScheduler {
  private running = false;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly pool: Pool,
    private readonly bus: EventBus,
    private readonly pollMs = 5_000
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    logger.info('dlq retry scheduler started');
    void this.loop();
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
  }

  private async loop(): Promise<void> {
    if (!this.running) return;
    try {
      await this.tick();
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.message : err }, 'dlq scheduler tick failed');
    } finally {
      if (this.running) {
        this.timer = setTimeout(() => void this.loop(), this.pollMs);
      }
    }
  }

  private async tick(): Promise<void> {
    const client = await this.pool.connect();
    try {
      const due = await repo.findDue(client, 20);
      for (const row of due) {
        if (row.attempts > env.DLQ_MAX_RETRIES) {
          await repo.markDiscarded(client, row.id);
          logger.warn({ id: row.id, eventId: row.event_id, attempts: row.attempts }, 'dlq entry discarded (max retries exceeded)');
          continue;
        }
        await this.replay(client, row);
      }
    } finally {
      client.release();
    }
  }

  private async replay(client: PoolClient, row: DeadLetterRow): Promise<void> {
    await repo.markReplaying(client, row.id);

    let envelope;
    try {
      envelope = parseEnvelope(typeof row.payload === 'string' ? row.payload : JSON.stringify(row.payload));
    } catch (err) {
      // Unparseable payload can never be replayed; discard.
      await repo.markDiscarded(client, row.id);
      logger.error({ id: row.id, eventId: row.event_id, err: err instanceof Error ? err.message : err }, 'dlq payload unparseable, discarded');
      return;
    }

    try {
      await this.bus.publish(envelope);
      await repo.markResolved(client, row.id);
      logger.info({ id: row.id, eventId: envelope.eventId, eventType: envelope.eventType }, 'dlq entry replayed successfully');
    } catch (err) {
      const backoffMs = Math.min(3_600_000, env.DLQ_RETRY_BASE_MS * 2 ** (row.attempts - 1));
      const nextRunAt = new Date(Date.now() + backoffMs).toISOString();
      await repo.schedule(client, row.id, nextRunAt);
      logger.error(
        { id: row.id, eventId: envelope.eventId, err: err instanceof Error ? err.message : err, nextRunAt },
        'dlq replay failed, scheduled retry'
      );
    }
  }

  /** Manual replay triggered through the API. */
  async replayById(id: string): Promise<DeadLetterRow> {
    const client = await this.pool.connect();
    try {
      const row = await repo.findById(client, id);
      if (!row) throw new Error('dead letter not found');
      if (row.status === 'discarded' || row.status === 'resolved') {
        // Allow replaying discarded/resolved entries manually (eventId dedupe
        // downstream keeps it safe).
      }
      await this.replay(client, row);
      const updated = await repo.findById(client, id);
      return updated!;
    } finally {
      client.release();
    }
  }
}
