import type { Pool, PoolClient } from 'pg';

type Queryable = Pool | PoolClient;

export interface PaymentRow {
  id: string;
  checkout_id: string;
  user_id: string;
  amount_cents: number;
  currency: string;
  status: string;
  provider: string;
  provider_transaction_id: string | null;
  failure_reason: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface WebhookEventRow {
  id: string;
  provider: string;
  provider_event_id: string;
  event_type: string;
  checkout_id: string | null;
  raw_payload: unknown;
  signature_header: string;
  received_at: string;
  status: string;
  processed_at: string | null;
}

export const paymentRepository = {
  async upsertPayment(
    q: Queryable,
    row: {
      id: string;
      checkoutId: string;
      userId: string;
      amountCents: number;
      currency: string;
      status: string;
      provider: string;
      providerTransactionId: string | null;
      failureReason: string | null;
      paidAt: string | null;
    }
  ): Promise<PaymentRow> {
    const { rows } = await q.query(
      `INSERT INTO payments
         (id, checkout_id, user_id, amount_cents, currency, status, provider, provider_transaction_id, failure_reason, paid_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (checkout_id) DO UPDATE SET
         status = CASE
           WHEN payments.status = 'succeeded' THEN 'succeeded'
           ELSE EXCLUDED.status
         END,
         provider_transaction_id = COALESCE(payments.provider_transaction_id, EXCLUDED.provider_transaction_id),
         paid_at = COALESCE(payments.paid_at, EXCLUDED.paid_at),
         failure_reason = CASE WHEN payments.status = 'succeeded' THEN payments.failure_reason ELSE EXCLUDED.failure_reason END,
         updated_at = now()
       RETURNING *`,
      [
        row.id,
        row.checkoutId,
        row.userId,
        row.amountCents,
        row.currency,
        row.status,
        row.provider,
        row.providerTransactionId,
        row.failureReason,
        row.paidAt
      ]
    );
    return rows[0];
  },

  async findByCheckout(q: Queryable, checkoutId: string): Promise<PaymentRow | null> {
    const { rows } = await q.query('SELECT * FROM payments WHERE checkout_id = $1', [checkoutId]);
    return rows[0] ?? null;
  },

  async insertWebhookEvent(
    q: Queryable,
    row: {
      id: string;
      provider: string;
      providerEventId: string;
      eventType: string;
      checkoutId: string | null;
      rawPayload: unknown;
      signatureHeader: string;
    }
  ): Promise<'new' | 'duplicate'> {
    const result = await q.query(
      `INSERT INTO webhook_events
         (id, provider, provider_event_id, event_type, checkout_id, raw_payload, signature_header)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (provider, provider_event_id) DO NOTHING
       RETURNING id`,
      [
        row.id,
        row.provider,
        row.providerEventId,
        row.eventType,
        row.checkoutId,
        JSON.stringify(row.rawPayload),
        row.signatureHeader
      ]
    );
    return result.rowCount && result.rowCount > 0 ? 'new' : 'duplicate';
  },

  async markWebhookProcessed(q: Queryable, id: string, status: 'processed' | 'failed'): Promise<void> {
    await q.query(
      `UPDATE webhook_events SET status = $2, processed_at = now() WHERE id = $1`,
      [id, status]
    );
  },

  async insertOutboxEvent(
    q: Queryable,
    row: { eventId: string; eventType: string; payload: string }
  ): Promise<void> {
    await q.query(
      'INSERT INTO outbox_events (event_id, event_type, payload) VALUES ($1, $2, $3::jsonb)',
      [row.eventId, row.eventType, row.payload]
    );
  }
};
