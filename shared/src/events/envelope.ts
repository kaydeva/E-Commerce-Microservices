import { z } from 'zod';
import { EVENT_DATA_VERSIONS, isKnownEventType, type EventDataMap, type EventType, type ServiceName } from './contracts';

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

const ENVELOPE_SCHEMA = z.object({
  eventId: z.string().uuid(),
  eventType: z.string().min(1),
  eventVersion: z.number().int().positive(),
  source: z.string().min(1),
  occurredAt: z.string().datetime(),
  correlationId: z.string().min(1),
  causationId: z.string().default(''),
  partitionKey: z.string().min(1),
  data: z.unknown()
});

export interface EnvelopeInput<T> {
  eventType: EventType;
  partitionKey: string;
  correlationId?: string;
  causationId?: string;
  source: ServiceName;
  data: T;
}

export function createEnvelope<T extends EventType>(
  input: EnvelopeInput<EventDataMap[T]>
): EventEnvelope<EventDataMap[T]> {
  return {
    eventId: crypto.randomUUID(),
    eventType: input.eventType,
    eventVersion: currentVersion(input.eventType),
    source: input.source,
    occurredAt: new Date().toISOString(),
    correlationId: input.correlationId ?? input.partitionKey,
    causationId: input.causationId ?? '',
    partitionKey: input.partitionKey,
    data: input.data
  };
}

/** Highest registered version of a given event type. */
export function currentVersion(type: EventType): number {
  const versions = EVENT_DATA_VERSIONS[type];
  if (!versions || versions.length === 0) throw new Error(`No schema registered for event type ${type}`);
  return versions.length;
}

/** Unknown / future event types are considered poison messages. */
export function parseEnvelope<T = unknown>(raw: string): EventEnvelope<T> {
  const parsed = ENVELOPE_SCHEMA.safeParse(JSON.parse(raw));
  if (!parsed.success) {
    throw new Error(`Invalid event envelope: ${parsed.error.message}`);
  }
  if (!isKnownEventType(parsed.data.eventType)) {
    throw new Error(`Unknown event type: ${parsed.data.eventType}`);
  }
  return parsed.data as unknown as EventEnvelope<T>;
}

/**
 * Validate the payload of an envelope against the schema registered for its
 * declared version. Returns the typed data or throws.
 */
export function validateEventData<T extends EventType>(
  type: T,
  version: number,
  data: unknown
): EventDataMap[T] {
  const versions = EVENT_DATA_VERSIONS[type];
  if (!versions || versions.length === 0) throw new Error(`No schema registered for event ${type}`);
  const schema = versions[version - 1];
  if (!schema) throw new Error(`No schema for ${type} v${version}`);
  return schema.parse(data) as EventDataMap[T];
}

/** Serialize + validate before hitting the wire. */
export function serializeEnvelope(envelope: EventEnvelope): string {
  validateEventData(envelope.eventType as never, envelope.eventVersion, envelope.data);
  return JSON.stringify(envelope);
}
