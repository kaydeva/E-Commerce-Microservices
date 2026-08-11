"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.inboxRegister = inboxRegister;
exports.inboxMarkProcessed = inboxMarkProcessed;
exports.inboxMarkError = inboxMarkError;
exports.acquireAggregateLock = acquireAggregateLock;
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
async function inboxRegister(pool, client, eventId, eventType, source, partitionKey, occurredAt, payload) {
    const result = await client.query(`INSERT INTO inbox_events (event_id, event_type, source, partition_key, occurred_at, payload)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (event_id) DO NOTHING
     RETURNING event_id`, [eventId, eventType, source, partitionKey, occurredAt, payload]);
    return result.rowCount && result.rowCount > 0 ? 'new' : 'duplicate';
}
async function inboxMarkProcessed(client, eventId) {
    await client.query('UPDATE inbox_events SET processed_at = now() WHERE event_id = $1', [eventId]);
}
async function inboxMarkError(client, eventId, error) {
    await client.query('UPDATE inbox_events SET error = $2 WHERE event_id = $1', [eventId, error.slice(0, 2000)]);
}
/**
 * Advisory lock keyed on the partition key serializes processing of events
 * belonging to the same aggregate (e.g. the same checkout), preventing two
 * events being processed concurrently by multiple consumers of the same queue.
 */
async function acquireAggregateLock(client, partitionKey) {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [partitionKey]);
}
//# sourceMappingURL=inbox.js.map