"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.EventBus = exports.DLQ_ALL_QUEUE = exports.DLX_EXCHANGE = exports.RETRY_EXCHANGE = exports.MAIN_EXCHANGE = void 0;
const amqplib_1 = __importDefault(require("amqplib"));
const logger_1 = require("../logger");
const errors_1 = require("../utils/errors");
const envelope_1 = require("./envelope");
/**
 * RabbitMQ topology used across the whole system:
 *
 *   exchange `events`       (topic, durable)   - main event stream
 *   exchange `events.retry` (topic, durable)   - routes to per-queue retry queues
 *   exchange `events.dlx`   (topic, durable)   - dead letter exchange
 *
 * A consumer queue `Q` is bound to one or more routing keys. For each binding
 * `(Q, RK)`:
 *   Q                        -> DLX `events.dlx`, routing key = Q (poison path)
 *   Q~<RK>.retry.<1..N>      -> TTL = backoff[i], DLX = `events`, RK = RK
 *
 * Retry flow:
 *   attempt fails  -> publish to events.retry (RK = `Q~<RK>.retry.<attempt>`), ack
 *   TTL expires    -> dead-lettered back to the main exchange under the ORIGINAL RK
 *   attempts used up -> nack(requeue=false) -> dead-lettered to events.dlx -> dlq.all
 *
 * Ordering: ONE consumer per queue with prefetch 1, so a queue's messages are
 * processed strictly in arrival order. Out-of-order *across* queues is handled
 * by the consumers' inbox + state machine, not by the broker.
 */
exports.MAIN_EXCHANGE = 'events';
exports.RETRY_EXCHANGE = 'events.retry';
exports.DLX_EXCHANGE = 'events.dlx';
exports.DLQ_ALL_QUEUE = 'dlq.all';
function retryQueueName(queue, routingKey, attempt) {
    const rk = routingKey.replace(/[^a-zA-Z0-9]/g, '_');
    return `${queue}~${rk}.retry.${attempt}`;
}
class EventBus {
    url;
    connection = null;
    channel = null;
    connecting = null;
    closed = false;
    constructor(url) {
        this.url = url;
    }
    async connect() {
        if (this.connection)
            return;
        if (this.connecting)
            return this.connecting;
        this.connecting = (async () => {
            const conn = await amqplib_1.default.connect(this.url, { heartbeat: 30 });
            conn.on('error', (err) => {
                logger_1.logger.error({ err: (0, errors_1.getErrorMessage)(err) }, 'RabbitMQ connection error');
                this.connection = null;
                this.channel = null;
            });
            conn.on('close', () => {
                logger_1.logger.warn('RabbitMQ connection closed');
                this.connection = null;
                this.channel = null;
                if (!this.closed) {
                    this.reconnect();
                }
            });
            const ch = await conn.createChannel();
            ch.on('error', (err) => logger_1.logger.error({ err: (0, errors_1.getErrorMessage)(err) }, 'RabbitMQ channel error'));
            ch.on('close', () => {
                logger_1.logger.warn('RabbitMQ channel closed');
                this.channel = null;
            });
            this.connection = conn;
            this.channel = ch;
            await this.ensureTopology();
            logger_1.logger.info('RabbitMQ connected');
        })();
        return this.connecting;
    }
    reconnect() {
        setTimeout(() => {
            if (!this.closed) {
                logger_1.logger.info('Reconnecting to RabbitMQ...');
                this.connecting = null;
                void this.connect().catch((err) => {
                    logger_1.logger.error({ err: (0, errors_1.getErrorMessage)(err) }, 'RabbitMQ reconnect failed');
                });
            }
        }, 2000);
    }
    async ensureTopology() {
        const ch = this.channel;
        if (!ch)
            throw new Error('RabbitMQ channel not ready');
        await ch.assertExchange(exports.MAIN_EXCHANGE, 'topic', { durable: true });
        await ch.assertExchange(exports.RETRY_EXCHANGE, 'topic', { durable: true });
        await ch.assertExchange(exports.DLX_EXCHANGE, 'topic', { durable: true });
        await ch.assertQueue(exports.DLQ_ALL_QUEUE, { durable: true });
        await ch.bindQueue(exports.DLQ_ALL_QUEUE, exports.DLX_EXCHANGE, '#');
    }
    async declareConsumerTopology(queue, routingKey, backoffMs, maxAttempts) {
        const ch = this.channel;
        if (!ch)
            throw new Error('RabbitMQ channel not ready');
        await ch.assertQueue(queue, {
            durable: true,
            deadLetterExchange: exports.DLX_EXCHANGE,
            deadLetterRoutingKey: queue
        });
        await ch.bindQueue(queue, exports.MAIN_EXCHANGE, routingKey);
        const retryLevels = Math.max(0, maxAttempts - 1);
        for (let i = 0; i < retryLevels; i++) {
            const ttl = backoffMs[Math.min(i, backoffMs.length - 1)];
            const rq = retryQueueName(queue, routingKey, i + 1);
            await ch.assertQueue(rq, {
                durable: true,
                messageTtl: ttl,
                deadLetterExchange: exports.MAIN_EXCHANGE,
                deadLetterRoutingKey: routingKey
            });
            await ch.bindQueue(rq, exports.RETRY_EXCHANGE, rq);
        }
    }
    async publish(envelope) {
        const ch = this.channel;
        if (!ch) {
            throw new Error('RabbitMQ channel not ready (publish)');
        }
        const body = (0, envelope_1.serializeEnvelope)(envelope);
        const ok = ch.publish(exports.MAIN_EXCHANGE, envelope.eventType, Buffer.from(body, 'utf8'), {
            persistent: true,
            contentType: 'application/json',
            headers: { 'x-source': envelope.source }
        });
        if (!ok) {
            // Channel buffer is full; backpressure signal. Throw so callers can retry later.
            throw new Error('RabbitMQ publish rejected by channel backpressure');
        }
        logger_1.logger.debug({ eventId: envelope.eventId, eventType: envelope.eventType }, 'event published');
    }
    /**
     * Subscribe to a queue for one or more routing keys, with automatic retry
     * (exponential backoff) and dead-lettering. Exactly one consumer is attached,
     * so messages on the queue are processed in strict arrival order.
     */
    async consume(binding, handler, options = {}) {
        await this.connect();
        const maxAttempts = options.maxAttempts ?? 3;
        const backoffMs = options.backoffMs ?? [1_000, 5_000, 30_000];
        for (const routingKey of binding.routingKeys) {
            await this.declareConsumerTopology(binding.queue, routingKey, backoffMs, maxAttempts);
        }
        const ch = this.channel;
        if (!ch)
            throw new Error('RabbitMQ channel not ready (consume)');
        await ch.prefetch(1);
        await ch.consume(binding.queue, (msg) => {
            if (!msg)
                return;
            void this.dispatch(binding.queue, handler, msg, maxAttempts).catch((err) => {
                logger_1.logger.fatal({ err: (0, errors_1.getErrorMessage)(err) }, 'consumer dispatch crashed');
            });
        });
        logger_1.logger.info({ queue: binding.queue, routingKeys: binding.routingKeys }, 'consumer started');
    }
    async dispatch(queue, handler, msg, maxAttempts) {
        const ch = this.channel;
        if (!ch)
            throw new Error('RabbitMQ channel not ready (dispatch)');
        const attempt = Number((msg.properties.headers ?? {})['x-retry-count'] ?? 0) + 1;
        const routingKey = msg.fields.routingKey;
        let envelope;
        try {
            envelope = (0, envelope_1.parseEnvelope)(msg.content.toString('utf8'));
        }
        catch (err) {
            // Unparseable envelope: it can never succeed, dead-letter immediately.
            logger_1.logger.error({ err: (0, errors_1.getErrorMessage)(err), queue, body: msg.content.toString('utf8').slice(0, 500) }, 'poison message (unparseable envelope)');
            ch.nack(msg, false, false);
            return;
        }
        try {
            await handler(envelope, msg);
            ch.ack(msg);
        }
        catch (err) {
            logger_1.logger.warn({ err: (0, errors_1.getErrorMessage)(err), eventId: envelope.eventId, eventType: envelope.eventType, attempt, queue }, 'event processing failed');
            if (attempt < maxAttempts) {
                const rq = retryQueueName(queue, routingKey, attempt);
                const ok = ch.publish(exports.RETRY_EXCHANGE, rq, msg.content, {
                    persistent: true,
                    headers: {
                        ...msg.properties.headers,
                        'x-retry-count': attempt,
                        'x-error': (0, errors_1.getErrorMessage)(err).slice(0, 1000)
                    }
                });
                if (!ok)
                    throw new Error('retry publish rejected by channel backpressure');
                ch.ack(msg);
            }
            else {
                // All attempts exhausted: route to the dead letter exchange automatically.
                logger_1.logger.error({ eventId: envelope.eventId, eventType: envelope.eventType, attempts: attempt }, 'event dead-lettered after exhausting retries');
                ch.nack(msg, false, false);
            }
        }
    }
    /**
     * Consume an existing queue without adding a retry ladder. Used for the
     * `dlq.all` queue, whose messages have already exhausted retries. A failed
     * handler requeues the message so the DLQ capture (DB write) is not lost.
     */
    async consumeRaw(queue, handler, options = {}) {
        await this.connect();
        const ch = this.channel;
        if (!ch)
            throw new Error('RabbitMQ channel not ready (consumeRaw)');
        await ch.assertQueue(queue, { durable: true });
        await ch.prefetch(options.prefetch ?? 1);
        await ch.consume(queue, (msg) => {
            if (!msg)
                return;
            void (async () => {
                try {
                    const envelope = (0, envelope_1.parseEnvelope)(msg.content.toString('utf8'));
                    await handler(envelope, msg);
                    ch.ack(msg);
                }
                catch (err) {
                    logger_1.logger.error({ err: (0, errors_1.getErrorMessage)(err), queue, body: msg.content.toString('utf8').slice(0, 500) }, 'dlq capture failed; requeueing');
                    ch.nack(msg, false, true);
                }
            })();
        });
        logger_1.logger.info({ queue }, 'raw consumer started');
    }
    async close() {
        this.closed = true;
        try {
            await this.channel?.close();
        }
        catch {
            /* ignore */
        }
        try {
            await this.connection?.close();
        }
        catch {
            /* ignore */
        }
        this.channel = null;
        this.connection = null;
    }
}
exports.EventBus = EventBus;
//# sourceMappingURL=bus.js.map