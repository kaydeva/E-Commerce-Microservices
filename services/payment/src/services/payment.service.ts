import type { Pool } from 'pg';
import { createEnvelope, logger, uuid } from '@commerce/shared';
import { paymentRepository as repo } from '../repositories/payment.repo';
import type { InitiatePaymentBody } from '../schemas';

export interface PaymentView {
  id: string;
  checkoutId: string;
  userId: string;
  amountCents: number;
  currency: string;
  status: string;
  provider: string;
  providerTransactionId: string | null;
}

/**
 * Creates a payment record and emits `payment.initiated`. In a real deployment
 * this is where the gateway's PaymentIntent/SetupIntent would be created
 * server-side; here we simulate a provider intent so the full flow is testable.
 */
export class PaymentService {
  constructor(private readonly pool: Pool) {}

  async initiate(body: InitiatePaymentBody): Promise<PaymentView> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const existing = await repo.findByCheckout(client, body.checkoutId);
      if (existing) {
        await client.query('COMMIT');
        return {
          id: existing.id,
          checkoutId: existing.checkout_id,
          userId: existing.user_id,
          amountCents: existing.amount_cents,
          currency: existing.currency,
          status: existing.status,
          provider: existing.provider,
          providerTransactionId: existing.provider_transaction_id
        };
      }

      const paymentId = uuid();
      const providerTransactionId = `pi_${uuid().replace(/-/g, '')}`;

      const payment = await repo.upsertPayment(client, {
        id: paymentId,
        checkoutId: body.checkoutId,
        userId: body.userId,
        amountCents: body.amountCents,
        currency: body.currency,
        status: 'processing',
        provider: 'stripe',
        providerTransactionId,
        failureReason: null,
        paidAt: null
      });

      const envelope = createEnvelope({
        eventType: 'payment.initiated',
        partitionKey: body.checkoutId,
        correlationId: body.checkoutId,
        source: 'payment-service',
        data: {
          paymentId: payment.id,
          checkoutId: body.checkoutId,
          userId: body.userId,
          amountCents: payment.amount_cents,
          currency: payment.currency,
          provider: 'stripe',
          initiatedAt: new Date().toISOString()
        }
      });

      await repo.insertOutboxEvent(client, {
        eventId: envelope.eventId,
        eventType: envelope.eventType,
        payload: JSON.stringify(envelope)
      });

      await client.query('COMMIT');

      logger.info({ checkoutId: body.checkoutId, paymentId: payment.id }, 'payment initiated');
      return {
        id: payment.id,
        checkoutId: payment.checkout_id,
        userId: payment.user_id,
        amountCents: payment.amount_cents,
        currency: payment.currency,
        status: payment.status,
        provider: payment.provider,
        providerTransactionId: payment.provider_transaction_id
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
