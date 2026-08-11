import { orderStateMachine, type OrderRow } from './state-machine';

const checkoutId = 'd4c2c1e4-0e2e-4f2a-8f6a-000000000001';
const userId = 'd4c2c1e4-0e2e-4f2a-8f6a-000000000002';

const checkoutCreated = {
  eventType: 'checkout.created' as const,
  data: {
    checkoutId,
    userId,
    currency: 'USD',
    totalAmountCents: 2499,
    items: [
      { sku: 'SKU-MUG-001', quantity: 1, unitPriceCents: 2499, name: 'Ceramic Coffee Mug' }
    ],
    shippingAddress: {
      name: 'Ada Lovelace',
      line1: '1 Analytical Engine Way',
      city: 'London',
      state: 'LND',
      postalCode: 'SW1A 1AA',
      country: 'GB'
    }
  }
};

const paymentCompleted = {
  eventType: 'payment.completed' as const,
  data: {
    paymentId: 'd4c2c1e4-0e2e-4f2a-8f6a-000000000010',
    checkoutId,
    userId,
    amountCents: 2499,
    currency: 'USD',
    provider: 'stripe',
    providerTransactionId: 'pi_test_123',
    paidAt: '2026-01-01T10:00:00.000Z'
  }
};

const paymentFailed = {
  eventType: 'payment.failed' as const,
  data: {
    paymentId: 'd4c2c1e4-0e2e-4f2a-8f6a-000000000011',
    checkoutId,
    userId,
    amountCents: 2499,
    currency: 'USD',
    provider: 'stripe',
    reason: 'card_declined',
    failedAt: '2026-01-01T10:00:01.000Z'
  }
};

function row(overrides: Partial<OrderRow> = {}): OrderRow {
  return {
    id: '11111111-1111-1111-1111-111111111111',
    checkout_id: checkoutId,
    user_id: userId,
    status: 'payment_pending',
    total_amount_cents: 2499,
    currency: 'USD',
    items: checkoutCreated.data.items,
    payment_id: null,
    paid_at: null,
    failure_reason: null,
    created_at: '2026-01-01T10:00:00.000Z',
    updated_at: '2026-01-01T10:00:00.000Z',
    ...overrides
  };
}

describe('order state machine', () => {
  it('creates a payment_pending order on checkout.created', () => {
    const d = orderStateMachine(null, checkoutCreated.eventType, checkoutCreated.data);
    expect(d.action).toBe('create');
    if (d.action !== 'create') return;
    expect(d.order.status).toBe('payment_pending');
    expect(d.order.items).toHaveLength(1);
    expect(d.emit?.eventType).toBe('order.created');
  });

  it('moves payment_pending -> paid on payment.completed', () => {
    const d = orderStateMachine(row(), paymentCompleted.eventType, paymentCompleted.data);
    expect(d.action).toBe('update');
    if (d.action !== 'update') return;
    expect(d.fields.status).toBe('paid');
    expect(d.fields.paymentId).toBe(paymentCompleted.data.paymentId);
    expect(d.emit).toBeUndefined();
  });

  it('handles OUT-OF-ORDER: payment.completed before checkout.created', () => {
    const d1 = orderStateMachine(null, paymentCompleted.eventType, paymentCompleted.data);
    expect(d1.action).toBe('create');
    if (d1.action !== 'create') return;
    expect(d1.order.status).toBe('payment_received');
    expect(d1.order.items).toBeNull();
    expect(d1.emit?.eventType).toBe('order.created');

    // The order now exists as payment_received; checkout.created finalizes it.
    const d2 = orderStateMachine(
      row({ status: 'payment_received', items: null, payment_id: paymentCompleted.data.paymentId }),
      checkoutCreated.eventType,
      checkoutCreated.data
    );
    expect(d2.action).toBe('update');
    if (d2.action !== 'update') return;
    expect(d2.fields.status).toBe('paid');
    expect(d2.fields.items).toEqual(checkoutCreated.data.items);
    expect(d2.emit).toBeUndefined();
  });

  it('fails a pending order on payment.failed and emits order.cancelled', () => {
    const d = orderStateMachine(row(), paymentFailed.eventType, paymentFailed.data);
    expect(d.action).toBe('update');
    if (d.action !== 'update') return;
    expect(d.fields.status).toBe('failed');
    expect(d.emit?.eventType).toBe('order.cancelled');
  });

  it('fills items on a failed order when checkout.created arrives late', () => {
    const d = orderStateMachine(
      row({ status: 'failed', items: null, payment_id: paymentFailed.data.paymentId }),
      checkoutCreated.eventType,
      checkoutCreated.data
    );
    expect(d.action).toBe('update');
    if (d.action !== 'update') return;
    expect(d.fields.items).toEqual(checkoutCreated.data.items);
    expect(d.fields.status).toBeUndefined();
  });

  it('ignores a duplicate payment.completed on an already-paid order', () => {
    const d = orderStateMachine(
      row({ status: 'paid', payment_id: paymentCompleted.data.paymentId }),
      paymentCompleted.eventType,
      paymentCompleted.data
    );
    expect(d.action).toBe('ignore');
  });

  it('does not regress a paid order when a stale payment.failed arrives', () => {
    const d = orderStateMachine(
      row({ status: 'paid', payment_id: paymentCompleted.data.paymentId }),
      paymentFailed.eventType,
      paymentFailed.data
    );
    expect(d.action).toBe('ignore');
    if (d.action !== 'ignore') return;
    expect(d.note).toMatch(/remains paid/);
  });

  it('reconciles a failed order when payment.completed arrives later', () => {
    const d = orderStateMachine(
      row({ status: 'failed', items: null }),
      paymentCompleted.eventType,
      paymentCompleted.data
    );
    expect(d.action).toBe('update');
    if (d.action !== 'update') return;
    expect(d.fields.status).toBe('paid');
    expect(d.note).toMatch(/reconciled/);
  });
});
