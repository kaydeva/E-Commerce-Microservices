import { type EventDataMap, type EventType, type ServiceName } from './contracts';
/**
 * Canonical event envelope. Every event published to the broker carries this
 * shape, which gives us idempotency (eventId), traceability (correlationId /
 * causationId) and per-entity ordering (partitionKey).
 */
export interface EventEnvelope<T = unknown> {
    eventId: string;
    eventType: EventType;
    eventVersion: number;
    source: ServiceName;
    occurredAt: string;
    correlationId: string;
    causationId: string;
    partitionKey: string;
    data: T;
}
export interface EnvelopeInput<T> {
    eventType: EventType;
    partitionKey: string;
    correlationId?: string;
    causationId?: string;
    source: ServiceName;
    data: T;
}
export declare function createEnvelope<T extends EventType>(input: EnvelopeInput<EventDataMap[T]>): EventEnvelope<EventDataMap[T]>;
/** Highest registered version of a given event type. */
export declare function currentVersion(type: EventType): number;
/** Unknown / future event types are considered poison messages. */
export declare function parseEnvelope<T = unknown>(raw: string): EventEnvelope<T>;
/**
 * Validate the payload of an envelope against the schema registered for its
 * declared version. Returns the typed data or throws.
 */
export declare function validateEventData<T extends EventType>(type: T, version: number, data: unknown): EventDataMap[T];
/** Serialize + validate before hitting the wire. */
export declare function serializeEnvelope(envelope: EventEnvelope): string;
