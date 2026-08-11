import { CHECKOUT_CREATED_DATA_V1 } from './contracts';
import { createEnvelope, parseEnvelope, serializeEnvelope, validateEventData } from './envelope';

const checkoutData = {
  checkoutId: 'd4c2c1e4-0e2e-4f2a-8f6a-000000000001',
  userId: 'd4c2c1e4-0e2e-4f2a-8f6a-000000000002',
  currency: 'USD',
  totalAmountCents: 2499,
  items: [{ sku: 'SKU-001', quantity: 1, unitPriceCents: 2499, name: 'Widget' }],
  shippingAddress: {
    name: 'Ada Lovelace',
    line1: '1 Analytical Engine Way',
    city: 'London',
    state: 'LND',
    postalCode: 'SW1A 1AA',
    country: 'GB'
  }
};

describe('event envelope', () => {
  it('builds a valid v1 envelope with idempotent identity fields', () => {
    const envelope = createEnvelope({
      eventType: 'checkout.created',
      partitionKey: checkoutData.checkoutId,
      source: 'checkout-service',
      data: checkoutData
    });

    expect(envelope.eventId).toMatch(/^[0-9a-f-]{36}$/);
    expect(envelope.eventVersion).toBe(1);
    expect(envelope.correlationId).toBe(checkoutData.checkoutId);
    expect(envelope.partitionKey).toBe(checkoutData.checkoutId);
    expect(envelope.source).toBe('checkout-service');

    const serialized = serializeEnvelope(envelope);
    const parsed = parseEnvelope(serialized);
    expect(parsed.eventId).toBe(envelope.eventId);
    expect(parsed.eventType).toBe('checkout.created');
    expect(parsed.data).toEqual(checkoutData);
  });

  it('serialize throws on data that does not match the registered schema', () => {
    const envelope = createEnvelope({
      eventType: 'checkout.created',
      partitionKey: checkoutData.checkoutId,
      source: 'checkout-service',
      data: { ...checkoutData, totalAmountCents: 'not-a-number' as unknown as number }
    });
    expect(() => serializeEnvelope(envelope)).toThrow();
  });

  it('rejects unknown event types at parse time (poison message detection)', () => {
    expect(() =>
      parseEnvelope(
        JSON.stringify({
          eventId: 'd4c2c1e4-0e2e-4f2a-8f6a-000000000009',
          eventType: 'totally.unknown',
          eventVersion: 1,
          source: 'checkout-service',
          occurredAt: new Date().toISOString(),
          correlationId: 'x',
          causationId: '',
          partitionKey: 'x',
          data: {}
        })
      )
    ).toThrow();
  });

  it('validateEventData resolves the right version schema', () => {
    expect(() => validateEventData('checkout.created', 1, checkoutData)).not.toThrow();
    expect(() => validateEventData('checkout.created', 1, { ...checkoutData, items: [] })).toThrow();
    expect(() => validateEventData('checkout.created', 99, checkoutData)).toThrow();
    expect(() => CHECKOUT_CREATED_DATA_V1.parse(checkoutData)).not.toThrow();
  });
});
