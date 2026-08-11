import { type ConsumeMessage } from 'amqplib';
import { type EventEnvelope } from './envelope';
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
export declare const MAIN_EXCHANGE = "events";
export declare const RETRY_EXCHANGE = "events.retry";
export declare const DLX_EXCHANGE = "events.dlx";
export declare const DLQ_ALL_QUEUE = "dlq.all";
export interface ConsumeBinding {
    queue: string;
    routingKeys: string[];
}
export interface ConsumeOptions {
    maxAttempts?: number;
    backoffMs?: number[];
}
export type EventHandler = (envelope: EventEnvelope, raw: ConsumeMessage) => Promise<void>;
export declare class EventBus {
    private readonly url;
    private connection;
    private channel;
    private connecting;
    private closed;
    constructor(url: string);
    connect(): Promise<void>;
    private reconnect;
    private ensureTopology;
    private declareConsumerTopology;
    publish(envelope: EventEnvelope): Promise<void>;
    /**
     * Subscribe to a queue for one or more routing keys, with automatic retry
     * (exponential backoff) and dead-lettering. Exactly one consumer is attached,
     * so messages on the queue are processed in strict arrival order.
     */
    consume(binding: ConsumeBinding, handler: EventHandler, options?: ConsumeOptions): Promise<void>;
    private dispatch;
    /**
     * Consume an existing queue without adding a retry ladder. Used for the
     * `dlq.all` queue, whose messages have already exhausted retries. A failed
     * handler requeues the message so the DLQ capture (DB write) is not lost.
     */
    consumeRaw(queue: string, handler: EventHandler, options?: {
        prefetch?: number;
    }): Promise<void>;
    close(): Promise<void>;
}
