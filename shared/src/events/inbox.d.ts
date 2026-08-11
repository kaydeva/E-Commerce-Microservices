import type { Pool } from 'pg';
/**
 * Inbox pattern — the consumer-side counterpart of the outbox.
 *
 * Every event received is first recorded in `inbox_events` (PK = eventId).
 * Re-deliveries (RabbitMQ guarantees at-least-once) collide on the PK and are
 * skipped, giving exactly-once processing semantics even though delivery is
 * at-least-once.
 *
 * Marking the inbox row "processed" happens INSIDE the same transaction that
 * applies the business change, so crash mid-processing cannot produce a state
 * where the inbox says processed but the business row was not written.
 */
export declare function inboxRegister(pool: Pool, client: {
    query: Pool['query'];
}, eventId: string, eventType: string, source: string, partitionKey: string, occurredAt: string, payload: string): Promise<'new' | 'duplicate'>;
export declare function inboxMarkProcessed(client: {
    query: Pool['query'];
}, eventId: string): Promise<void>;
export declare function inboxMarkError(client: {
    query: Pool['query'];
}, eventId: string, error: string): Promise<void>;
/**
 * Advisory lock keyed on the partition key serializes processing of events
 * belonging to the same aggregate (e.g. the same checkout), preventing two
 * events being processed concurrently by multiple consumers of the same queue.
 */
export declare function acquireAggregateLock(client: {
    query: Pool['query'];
}, partitionKey: string): Promise<void>;
