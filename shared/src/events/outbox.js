"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OutboxRelay = void 0;
const config_1 = require("../config");
const logger_1 = require("../logger");
const errors_1 = require("../utils/errors");
const envelope_1 = require("./envelope");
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
class OutboxRelay {
    pool;
    bus;
    options;
    running = false;
    timer = null;
    constructor(pool, bus, options = {}) {
        this.pool = pool;
        this.bus = bus;
        this.options = options;
    }
    async start() {
        if (this.running)
            return;
        this.running = true;
        logger_1.logger.info('outbox relay started');
        await this.tick();
    }
    async stop() {
        this.running = false;
        if (this.timer)
            clearTimeout(this.timer);
    }
    async tick() {
        if (!this.running)
            return;
        try {
            await this.flushOnce();
        }
        catch (err) {
            logger_1.logger.error({ err: (0, errors_1.getErrorMessage)(err) }, 'outbox relay tick failed');
        }
        finally {
            if (this.running) {
                this.timer = setTimeout(() => void this.tick(), this.options.pollMs ?? config_1.env.OUTBOX_POLL_MS);
            }
        }
    }
    async flushOnce() {
        const client = await this.pool.connect();
        const batchSize = this.options.batchSize ?? 50;
        let published = 0;
        try {
            await client.query('BEGIN');
            // Lock the batch so concurrent relay instances (or restarts) don't double-publish.
            const { rows } = await client.query(`SELECT event_id, event_type, payload, created_at
           FROM outbox_events
          WHERE sent_at IS NULL
          ORDER BY id
          LIMIT $1
          FOR UPDATE SKIP LOCKED`, [batchSize]);
            for (const row of rows) {
                try {
                    const envelope = (0, envelope_1.parseEnvelope)(row.payload);
                    await this.bus.publish(envelope);
                    await client.query('UPDATE outbox_events SET sent_at = now() WHERE event_id = $1', [row.event_id]);
                    published += 1;
                }
                catch (err) {
                    // Do not commit the sent_at update for this event; leave it for next tick.
                    logger_1.logger.warn({ eventId: row.event_id, eventType: row.event_type, err: (0, errors_1.getErrorMessage)(err) }, 'outbox publish failed, will retry');
                }
            }
            await client.query('COMMIT');
            return published;
        }
        catch (err) {
            await client.query('ROLLBACK');
            logger_1.logger.error({ err: (0, errors_1.getErrorMessage)(err) }, 'outbox flush transaction failed');
            return 0;
        }
        finally {
            client.release();
        }
    }
}
exports.OutboxRelay = OutboxRelay;
//# sourceMappingURL=outbox.js.map