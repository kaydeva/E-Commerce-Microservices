"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createEnvelope = createEnvelope;
exports.currentVersion = currentVersion;
exports.parseEnvelope = parseEnvelope;
exports.validateEventData = validateEventData;
exports.serializeEnvelope = serializeEnvelope;
const zod_1 = require("zod");
const contracts_1 = require("./contracts");
const ENVELOPE_SCHEMA = zod_1.z.object({
    eventId: zod_1.z.string().uuid(),
    eventType: zod_1.z.string().min(1),
    eventVersion: zod_1.z.number().int().positive(),
    source: zod_1.z.string().min(1),
    occurredAt: zod_1.z.string().datetime(),
    correlationId: zod_1.z.string().min(1),
    causationId: zod_1.z.string().min(1),
    partitionKey: zod_1.z.string().min(1),
    data: zod_1.z.unknown()
});
function createEnvelope(input) {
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
function currentVersion(type) {
    const versions = contracts_1.EVENT_DATA_VERSIONS[type];
    if (!versions || versions.length === 0)
        throw new Error(`No schema registered for event type ${type}`);
    return versions.length;
}
/** Unknown / future event types are considered poison messages. */
function parseEnvelope(raw) {
    const parsed = ENVELOPE_SCHEMA.safeParse(JSON.parse(raw));
    if (!parsed.success) {
        throw new Error(`Invalid event envelope: ${parsed.error.message}`);
    }
    if (!(0, contracts_1.isKnownEventType)(parsed.data.eventType)) {
        throw new Error(`Unknown event type: ${parsed.data.eventType}`);
    }
    return parsed.data;
}
/**
 * Validate the payload of an envelope against the schema registered for its
 * declared version. Returns the typed data or throws.
 */
function validateEventData(type, version, data) {
    const versions = contracts_1.EVENT_DATA_VERSIONS[type];
    if (!versions || versions.length === 0)
        throw new Error(`No schema registered for event ${type}`);
    const schema = versions[version - 1];
    if (!schema)
        throw new Error(`No schema for ${type} v${version}`);
    return schema.parse(data);
}
/** Serialize + validate before hitting the wire. */
function serializeEnvelope(envelope) {
    validateEventData(envelope.eventType, envelope.eventVersion, envelope.data);
    return JSON.stringify(envelope);
}
//# sourceMappingURL=envelope.js.map