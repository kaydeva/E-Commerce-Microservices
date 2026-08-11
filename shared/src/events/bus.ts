import amqplib, { type Channel, type ChannelModel, type ConsumeMessage } from 'amqplib';
import { logger } from '../logger';
import { getErrorMessage } from '../utils/errors';
import { parseEnvelope, serializeEnvelope, type EventEnvelope } from './envelope';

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

export const MAIN_EXCHANGE = 'events';
export const RETRY_EXCHANGE = 'events.retry';
export const DLX_EXCHANGE = 'events.dlx';
export const DLQ_ALL_QUEUE = 'dlq.all';

export interface ConsumeBinding {
  queue: string;
  routingKeys: string[];
}

export interface ConsumeOptions {
  maxAttempts?: number;
  backoffMs?: number[];
}

export type EventHandler = (envelope: EventEnvelope, raw: ConsumeMessage) => Promise<void>;

function retryQueueName(queue: string, routingKey: string, attempt: number): string {
  const rk = routingKey.replace(/[^a-zA-Z0-9]/g, '_');
  return `${queue}~${rk}.retry.${attempt}`;
}

export class EventBus {
  private connection: ChannelModel | null = null;
  private channel: Channel | null = null;
  private connecting: Promise<void> | null = null;
  private closed = false;

  constructor(private readonly url: string) {}

  async connect(): Promise<void> {
    if (this.connection) return;
    if (this.connecting) return this.connecting;

    this.connecting = (async () => {
      const conn = await amqplib.connect(this.url, { heartbeat: 30 });
      conn.on('error', (err) => {
        logger.error({ err: getErrorMessage(err) }, 'RabbitMQ connection error');
        this.connection = null;
        this.channel = null;
      });
      conn.on('close', () => {
        logger.warn('RabbitMQ connection closed');
        this.connection = null;
        this.channel = null;
        if (!this.closed) {
          this.reconnect();
        }
      });
      const ch = await conn.createChannel();
      ch.on('error', (err) => logger.error({ err: getErrorMessage(err) }, 'RabbitMQ channel error'));
      ch.on('close', () => {
        logger.warn('RabbitMQ channel closed');
        this.channel = null;
      });

      this.connection = conn;
      this.channel = ch;
      await this.ensureTopology();
      logger.info('RabbitMQ connected');
    })();

    return this.connecting;
  }

  private reconnect(): void {
    setTimeout(() => {
      if (!this.closed) {
        logger.info('Reconnecting to RabbitMQ...');
        this.connecting = null;
        void this.connect().catch((err) => {
          logger.error({ err: getErrorMessage(err) }, 'RabbitMQ reconnect failed');
        });
      }
    }, 2000);
  }

  private async ensureTopology(): Promise<void> {
    const ch = this.channel;
    if (!ch) throw new Error('RabbitMQ channel not ready');

    await ch.assertExchange(MAIN_EXCHANGE, 'topic', { durable: true });
    await ch.assertExchange(RETRY_EXCHANGE, 'topic', { durable: true });
    await ch.assertExchange(DLX_EXCHANGE, 'topic', { durable: true });

    await ch.assertQueue(DLQ_ALL_QUEUE, { durable: true });
    await ch.bindQueue(DLQ_ALL_QUEUE, DLX_EXCHANGE, '#');
  }

  private async declareConsumerTopology(queue: string, routingKey: string, backoffMs: number[], maxAttempts: number): Promise<void> {
    const ch = this.channel;
    if (!ch) throw new Error('RabbitMQ channel not ready');

    await ch.assertQueue(queue, {
      durable: true,
      deadLetterExchange: DLX_EXCHANGE,
      deadLetterRoutingKey: queue
    });
    await ch.bindQueue(queue, MAIN_EXCHANGE, routingKey);

    const retryLevels = Math.max(0, maxAttempts - 1);
    for (let i = 0; i < retryLevels; i++) {
      const ttl = backoffMs[Math.min(i, backoffMs.length - 1)];
      const rq = retryQueueName(queue, routingKey, i + 1);
      await ch.assertQueue(rq, {
        durable: true,
        messageTtl: ttl,
        deadLetterExchange: MAIN_EXCHANGE,
        deadLetterRoutingKey: routingKey
      });
      await ch.bindQueue(rq, RETRY_EXCHANGE, rq);
    }
  }

  async publish(envelope: EventEnvelope): Promise<void> {
    const ch = this.channel;
    if (!ch) {
      throw new Error('RabbitMQ channel not ready (publish)');
    }
    const body = serializeEnvelope(envelope);
    const ok = ch.publish(MAIN_EXCHANGE, envelope.eventType, Buffer.from(body, 'utf8'), {
      persistent: true,
      contentType: 'application/json',
      headers: { 'x-source': envelope.source }
    });
    if (!ok) {
      // Channel buffer is full; backpressure signal. Throw so callers can retry later.
      throw new Error('RabbitMQ publish rejected by channel backpressure');
    }
    logger.debug({ eventId: envelope.eventId, eventType: envelope.eventType }, 'event published');
  }

  /**
   * Subscribe to a queue for one or more routing keys, with automatic retry
   * (exponential backoff) and dead-lettering. Exactly one consumer is attached,
   * so messages on the queue are processed in strict arrival order.
   */
  async consume(binding: ConsumeBinding, handler: EventHandler, options: ConsumeOptions = {}): Promise<void> {
    await this.connect();
    const maxAttempts = options.maxAttempts ?? 3;
    const backoffMs = options.backoffMs ?? [1_000, 5_000, 30_000];

    for (const routingKey of binding.routingKeys) {
      await this.declareConsumerTopology(binding.queue, routingKey, backoffMs, maxAttempts);
    }

    const ch = this.channel;
    if (!ch) throw new Error('RabbitMQ channel not ready (consume)');

    await ch.prefetch(1);
    await ch.consume(binding.queue, (msg) => {
      if (!msg) return;
      void this.dispatch(binding.queue, handler, msg, maxAttempts).catch((err) => {
        logger.fatal({ err: getErrorMessage(err) }, 'consumer dispatch crashed');
      });
    });
    logger.info({ queue: binding.queue, routingKeys: binding.routingKeys }, 'consumer started');
  }

  private async dispatch(
    queue: string,
    handler: EventHandler,
    msg: ConsumeMessage,
    maxAttempts: number
  ): Promise<void> {
    const ch = this.channel;
    if (!ch) throw new Error('RabbitMQ channel not ready (dispatch)');

    const attempt = Number((msg.properties.headers ?? {})['x-retry-count'] ?? 0) + 1;
    const routingKey = msg.fields.routingKey;

    let envelope: EventEnvelope;
    try {
      envelope = parseEnvelope(msg.content.toString('utf8'));
    } catch (err) {
      // Unparseable envelope: it can never succeed, dead-letter immediately.
      logger.error(
        { err: getErrorMessage(err), queue, body: msg.content.toString('utf8').slice(0, 500) },
        'poison message (unparseable envelope)'
      );
      ch.nack(msg, false, false);
      return;
    }

    try {
      await handler(envelope, msg);
      ch.ack(msg);
    } catch (err) {
      logger.warn(
        { err: getErrorMessage(err), eventId: envelope.eventId, eventType: envelope.eventType, attempt, queue },
        'event processing failed'
      );

      if (attempt < maxAttempts) {
        const rq = retryQueueName(queue, routingKey, attempt);
        const ok = ch.publish(
          RETRY_EXCHANGE,
          rq,
          msg.content,
          {
            persistent: true,
            headers: {
              ...msg.properties.headers,
              'x-retry-count': attempt,
              'x-error': getErrorMessage(err).slice(0, 1000)
            }
          }
        );
        if (!ok) throw new Error('retry publish rejected by channel backpressure');
        ch.ack(msg);
      } else {
        // All attempts exhausted: route to the dead letter exchange automatically.
        logger.error(
          { eventId: envelope.eventId, eventType: envelope.eventType, attempts: attempt },
          'event dead-lettered after exhausting retries'
        );
        ch.nack(msg, false, false);
      }
    }
  }

  /**
   * Consume an existing queue without adding a retry ladder. Used for the
   * `dlq.all` queue, whose messages have already exhausted retries. A failed
   * handler requeues the message so the DLQ capture (DB write) is not lost.
   */
  async consumeRaw(queue: string, handler: EventHandler, options: { prefetch?: number } = {}): Promise<void> {
    await this.connect();
    const ch = this.channel;
    if (!ch) throw new Error('RabbitMQ channel not ready (consumeRaw)');

    await ch.assertQueue(queue, { durable: true });
    await ch.prefetch(options.prefetch ?? 1);
    await ch.consume(queue, (msg) => {
      if (!msg) return;
      void (async () => {
        try {
          const envelope = parseEnvelope(msg.content.toString('utf8'));
          await handler(envelope, msg);
          ch.ack(msg);
        } catch (err) {
          logger.error(
            { err: getErrorMessage(err), queue, body: msg.content.toString('utf8').slice(0, 500) },
            'dlq capture failed; requeueing'
          );
          ch.nack(msg, false, true);
        }
      })();
    });
    logger.info({ queue }, 'raw consumer started');
  }

  async close(): Promise<void> {
    this.closed = true;
    try {
      await this.channel?.close();
    } catch {
      /* ignore */
    }
    try {
      await this.connection?.close();
    } catch {
      /* ignore */
    }
    this.channel = null;
    this.connection = null;
  }
}
