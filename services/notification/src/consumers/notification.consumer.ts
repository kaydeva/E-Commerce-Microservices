import type { Pool } from 'pg';
import {
  EventBus,
  inboxMarkProcessed,
  inboxRegister,
  logger,
  uuid,
  validateEventData,
  type EventEnvelope
} from '@commerce/shared';
import { notificationRepository as repo } from '../repositories/notification.repo';
import { Messenger, templates } from '../services/messenger';

const HANDLED_EVENT_TYPES = ['payment.completed', 'payment.failed', 'order.created', 'order.cancelled'] as const;

interface MessagePlan {
  userId: string;
  template: keyof typeof templates;
  channel: 'email' | 'sms';
  subject: string;
  body: string;
}

function planMessage(envelope: EventEnvelope): MessagePlan | null {
  switch (envelope.eventType) {
    case 'payment.completed': {
      const d = validateEventData('payment.completed', envelope.eventVersion, envelope.data);
      const t = templates.payment_received({ checkoutId: d.checkoutId, amountCents: d.amountCents, currency: d.currency });
      return { userId: d.userId, template: 'payment_received', channel: 'email', subject: t.subject, body: t.body };
    }
    case 'payment.failed': {
      const d = validateEventData('payment.failed', envelope.eventVersion, envelope.data);
      const t = templates.payment_failed({ checkoutId: d.checkoutId, reason: d.reason });
      return { userId: d.userId, template: 'payment_failed', channel: 'email', subject: t.subject, body: t.body };
    }
    case 'order.created': {
      const d = validateEventData('order.created', envelope.eventVersion, envelope.data);
      // Only send a confirmation when we actually know the contents/amount.
      if (!d.items || d.items.length === 0 || d.totalAmountCents === null || d.totalAmountCents === undefined) {
        return null;
      }
      const t = templates.order_confirmation({
        orderId: d.orderId,
        totalAmountCents: d.totalAmountCents,
        currency: d.currency
      });
      return { userId: d.userId, template: 'order_confirmation', channel: 'email', subject: t.subject, body: t.body };
    }
    case 'order.cancelled': {
      const d = validateEventData('order.cancelled', envelope.eventVersion, envelope.data);
      const t = templates.order_cancelled({ orderId: d.orderId, reason: d.reason });
      return { userId: d.userId, template: 'order_cancelled', channel: 'email', subject: t.subject, body: t.body };
    }
    default:
      return null;
  }
}

export async function registerNotificationConsumers(pool: Pool, bus: EventBus): Promise<void> {
  const messenger = new Messenger();

  await bus.consume(
    {
      queue: 'notification.events',
      routingKeys: ['payment.completed', 'payment.failed', 'order.created', 'order.cancelled']
    },
    async (envelope: EventEnvelope) => {
      if (!(HANDLED_EVENT_TYPES as readonly string[]).includes(envelope.eventType)) return;
      const plan = planMessage(envelope);
      if (!plan) return;

      const client = await pool.connect();
      try {
        let shouldSend = true;

        await client.query('BEGIN');
        const inboxResult = await inboxRegister(
          pool,
          client,
          envelope.eventId,
          envelope.eventType,
          envelope.source,
          envelope.partitionKey,
          envelope.occurredAt,
          JSON.stringify(envelope.data)
        );

        if (inboxResult === 'duplicate') {
          const existing = await repo.findBySourceEventId(client, envelope.eventId);
          // A previous attempt may have committed the row but failed to deliver.
          shouldSend = existing !== null && (existing.status === 'pending' || existing.status === 'failed');
        } else {
          await repo.insert(client, {
            id: uuid(),
            userId: plan.userId,
            channel: plan.channel,
            template: plan.template,
            subject: plan.subject,
            body: plan.body,
            payload: envelope.data,
            sourceEventId: envelope.eventId
          });
          await inboxMarkProcessed(client, envelope.eventId);
        }
        await client.query('COMMIT');

        if (shouldSend) {
          try {
            if (plan.channel === 'email') {
              await messenger.sendEmail({ to: `${plan.userId}@commerce.local`, subject: plan.subject, body: plan.body });
            } else {
              await messenger.sendSms({ to: plan.userId, body: plan.body });
            }
            await repo.markSent(pool, envelope.eventId);
            logger.info({ eventId: envelope.eventId, template: plan.template }, 'notification sent');
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            await repo.markFailed(pool, envelope.eventId, message);
            // Re-throw so the broker retries the event (ladder -> DLQ). The
            // inbox duplicate path will pick up the pending/failed row and
            // retry delivery only, never double-writing.
            throw err;
          }
        }
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    { maxAttempts: 3, backoffMs: [1_000, 5_000, 30_000] }
  );
}
