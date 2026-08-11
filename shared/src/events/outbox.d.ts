import type { Pool } from 'pg';
import type { EventBus } from './bus';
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
export declare class OutboxRelay {
    private readonly pool;
    private readonly bus;
    private readonly options;
    private running;
    private timer;
    constructor(pool: Pool, bus: EventBus, options?: {
        pollMs?: number;
        batchSize?: number;
    });
    start(): Promise<void>;
    stop(): Promise<void>;
    private tick;
    flushOnce(): Promise<number>;
}
