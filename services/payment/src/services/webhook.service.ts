import type { Pool } from 'pg';
import {
  createEnvelope,
  logger,
  UnauthorizedError,
  uuid,
  ValidationError,
  verifyStripeLikeSignature
} from '@commerce/shared';
import { paymentRepository as repo } from '../repositories/payment.repo';
import { STRIPE_WEBHOOK_EVENT, type StripeWebhookEvent } from '../schemas';

export type WebhookOutcome = 'completed' | 'failed' | 'ignored';

const PROVIDER_EVENT_MAP: Record<string, WebhookOutcome> = {
  'payment_intent.succeeded': 'completed',
  'payment_intent.payment_failed': 'failed'
};

export class WebhookService {
  constructor(
    private readonly pool: Pool,
    private readonly secret: string,
    private readonly toleranceSeconds: number,
    private readonly source: 'payment-service' = 'payment-service'
  ) {}

  /**
   * Entry point for the webhook endpoint.
   * 1. Verifies the gateway signature over the RAW body.
   * 2. Deduplicates on the gateway's own event id.
   * 3. Upserts the payment and enqueues `payment.completed`/`payment.failed`
   *    into the transactional outbox.
   * Returns `{ received: true }` for 200 responses.
   */
  async handle(rawBody: string, signatureHeader: string | undefined): Promise<{ received: boolean }> {
    const verified = verifyStripeLikeSignature(this.secret, rawBody, signatureHeader, this.toleranceSeconds);
    if (!verified) {
      throw new UnauthorizedError('Invalid webhook signature');
    }

    let payload: StripeWebhookEvent;
    try {
      payload = STRIPE_WEBHOOK_EVENT.parse(JSON.parse(rawBody));
    } catch (err) {
      throw new ValidationError('Malformed webhook payload', err);
    }

    const outcome = PROVIDER_EVENT_MAP[payload.type] ?? 'ignored';

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const webhookId = uuid();
      const checkoutId = payload.data.object.metadata?.checkoutId ?? null;
      const insertion = await repo.insertWebhookEvent(client, {
        id: webhookId,
        provider: 'stripe',
        providerEventId: payload.id,
        eventType: payload.type,
        checkoutId,
        rawPayload: payload,
        signatureHeader: signatureHeader ?? ''
      });

      if (insertion === 'duplicate') {
        // Gateway retried an event we already fully processed.
        await client.query('COMMIT');
        logger.info({ eventId: payload.id }, 'duplicate webhook event, skipped');
        return { received: true };
      }

      if (outcome === 'ignored') {
        await repo.markWebhookProcessed(client, webhookId, 'processed');
        await client.query('COMMIT');
        logger.info({ eventId: payload.id, type: payload.type }, 'webhook event ignored (no action)');
        return { received: true };
      }

      const userId = payload.data.object.metadata?.userId;
      if (!checkoutId || !userId) {
        await client.query('ROLLBACK');
        throw new ValidationError('Webhook metadata must contain checkoutId and userId');
      }

      // Fraud / drift guard: never trust a webhook amount blindly. Compare
      // against any payment row we already hold for this checkout.
      const existing = await repo.findByCheckout(client, checkoutId);
      if (existing && existing.amount_cents !== payload.data.object.amount) {
        logger.warn(
          { checkoutId, expected: existing.amount_cents, received: payload.data.object.amount },
          'webhook amount differs from stored payment amount'
        );
      }

      const object = payload.data.object;
      const paymentId = uuid();
      const paidAt = new Date(payload.created * 1000).toISOString();

      const payment = await repo.upsertPayment(client, {
        id: paymentId,
        checkoutId,
        userId,
        amountCents: object.amount,
        currency: object.currency.toUpperCase(),
        status: outcome === 'completed' ? 'succeeded' : 'failed',
        provider: 'stripe',
        providerTransactionId: object.id,
        failureReason: outcome === 'failed' ? object.last_payment_error?.message ?? 'Payment declined by provider' : null,
        paidAt: outcome === 'completed' ? paidAt : null
      });

      const envelope =
        outcome === 'completed'
          ? createEnvelope({
              eventType: 'payment.completed',
              partitionKey: checkoutId,
              correlationId: checkoutId,
              source: this.source,
              data: {
                paymentId: payment.id,
                checkoutId,
                userId,
                amountCents: payment.amount_cents,
                currency: payment.currency,
                provider: 'stripe',
                providerTransactionId: object.id,
                paidAt
              }
            })
          : createEnvelope({
              eventType: 'payment.failed',
              partitionKey: checkoutId,
              correlationId: checkoutId,
              source: this.source,
              data: {
                paymentId: payment.id,
                checkoutId,
                userId,
                amountCents: payment.amount_cents,
                currency: payment.currency,
                provider: 'stripe',
                reason: payment.failure_reason ?? 'Payment failed',
                failedAt: new Date().toISOString()
              }
            });

      await repo.insertOutboxEvent(client, {
        eventId: envelope.eventId,
        eventType: envelope.eventType,
        payload: JSON.stringify(envelope)
      });

      await repo.markWebhookProcessed(client, webhookId, 'processed');
      await client.query('COMMIT');

      logger.info(
        { eventId: payload.id, checkoutId, outcome, transactionId: object.id },
        'webhook processed'
      );
      return { received: true };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
