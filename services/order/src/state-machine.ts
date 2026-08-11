import {
  uuid,
  type CartItem,
  type CheckoutCreatedData,
  type EventType,
  type PaymentCompletedData,
  type PaymentFailedData
} from '@commerce/shared';
import type { OrderRow } from './repositories/order.repo';

export type { OrderRow };

/**
 * The order state machine is the single source of truth for how the order
 * aggregate evolves. It is deliberately tolerant of out-of-order arrivals:
 *
 *   checkout.created   -> creates a `payment_pending` order (or fills items on
 *                          an existing `payment_received` order)
 *   payment.completed  -> `payment_pending`/`payment_received` -> `paid`
 *   payment.failed     -> `payment_pending`/`payment_received` -> `failed`
 *
 * A `payment.completed` that arrives before `checkout.created` creates a
 * `payment_received` order that is later completed when checkout data lands.
 * This makes the aggregate convergent regardless of delivery order.
 */

export type OrderStatus = 'payment_pending' | 'payment_received' | 'paid' | 'failed' | 'cancelled';

export interface OrderFields {
  status: OrderStatus;
  totalAmountCents: number | null;
  currency: string | null;
  items: CartItem[] | null;
  paymentId: string | null;
  paidAt: string | null;
  failureReason: string | null;
}

export interface EmitRequest {
  eventType: 'order.created' | 'order.cancelled';
  data: unknown;
}

export type Decision =
  | { action: 'ignore'; reason: string; note?: string }
  | { action: 'create'; order: OrderFields & { id: string; checkoutId: string; userId: string }; emit?: EmitRequest; note?: string }
  | { action: 'update'; orderId: string; fields: Partial<OrderFields>; emit?: EmitRequest; note?: string };

export type OrderEventData = CheckoutCreatedData | PaymentCompletedData | PaymentFailedData;

function nowIso(): string {
  return new Date().toISOString();
}

export function orderStateMachine(
  current: OrderRow | null,
  eventType: EventType,
  data: OrderEventData
): Decision {
  switch (eventType) {
    case 'checkout.created': {
      const checkout = data as CheckoutCreatedData;
      const items = checkout.items as CartItem[];

      if (!current) {
        const orderId = uuid();
        return {
          action: 'create',
          order: {
            id: orderId,
            checkoutId: checkout.checkoutId,
            userId: checkout.userId,
            status: 'payment_pending',
            totalAmountCents: checkout.totalAmountCents,
            currency: checkout.currency,
            items,
            paymentId: null,
            paidAt: null,
            failureReason: null
          },
          emit: {
            eventType: 'order.created',
            data: {
              orderId,
              checkoutId: checkout.checkoutId,
              userId: checkout.userId,
              status: 'payment_pending',
              totalAmountCents: checkout.totalAmountCents,
              currency: checkout.currency,
              items,
              createdAt: nowIso()
            }
          }
        };
      }

      if (current.status === 'payment_received') {
        // Out-of-order: payment completed before checkout data arrived.
        // Fill the details and mark paid — the order was already created.
        return {
          action: 'update',
          orderId: current.id,
          fields: {
            status: 'paid',
            totalAmountCents: checkout.totalAmountCents,
            currency: checkout.currency,
            items
          },
          note: 'checkout.created arrived after payment.completed'
        };
      }

      if (current.status === 'failed') {
        // Payment failed before we knew what was in the cart; fill the details.
        return {
          action: 'update',
          orderId: current.id,
          fields: {
            totalAmountCents: checkout.totalAmountCents,
            currency: checkout.currency,
            items
          },
          note: 'filled items on failed order'
        };
      }

      return { action: 'ignore', reason: `checkout already known (${current.status})` };
    }

    case 'payment.completed': {
      const payment = data as PaymentCompletedData;

      if (!current) {
        // Out-of-order: payment landed before any checkout event.
        const orderId = uuid();
        return {
          action: 'create',
          order: {
            id: orderId,
            checkoutId: payment.checkoutId,
            userId: payment.userId,
            status: 'payment_received',
            totalAmountCents: payment.amountCents,
            currency: payment.currency,
            items: null,
            paymentId: payment.paymentId,
            paidAt: payment.paidAt,
            failureReason: null
          },
          emit: {
            eventType: 'order.created',
            data: {
              orderId,
              checkoutId: payment.checkoutId,
              userId: payment.userId,
              status: 'payment_received',
              totalAmountCents: payment.amountCents,
              currency: payment.currency,
              items: null,
              paymentId: payment.paymentId,
              createdAt: nowIso()
            }
          }
        };
      }

      if (current.status === 'payment_pending' || current.status === 'payment_received') {
        return {
          action: 'update',
          orderId: current.id,
          fields: {
            status: 'paid',
            paymentId: payment.paymentId,
            paidAt: payment.paidAt,
            totalAmountCents: current.total_amount_cents ?? payment.amountCents,
            currency: current.currency ?? payment.currency
          }
        };
      }

      if (current.status === 'failed') {
        // Reconciliation: a payment that was reported failed then succeeded.
        return {
          action: 'update',
          orderId: current.id,
          fields: {
            status: 'paid',
            paymentId: payment.paymentId,
            paidAt: payment.paidAt
          },
          note: 'reconciled failed -> paid after payment.completed'
        };
      }

      return { action: 'ignore', reason: `payment outcome already applied (${current.status})` };
    }

    case 'payment.failed': {
      const payment = data as PaymentFailedData;

      if (!current) {
        const orderId = uuid();
        return {
          action: 'create',
          order: {
            id: orderId,
            checkoutId: payment.checkoutId,
            userId: payment.userId,
            status: 'failed',
            totalAmountCents: payment.amountCents,
            currency: payment.currency,
            items: null,
            paymentId: payment.paymentId,
            paidAt: null,
            failureReason: payment.reason
          },
          emit: {
            eventType: 'order.cancelled',
            data: {
              orderId,
              checkoutId: payment.checkoutId,
              userId: payment.userId,
              reason: payment.reason
            }
          }
        };
      }

      if (current.status === 'payment_pending' || current.status === 'payment_received') {
        return {
          action: 'update',
          orderId: current.id,
          fields: {
            status: 'failed',
            paymentId: payment.paymentId,
            failureReason: payment.reason
          },
          emit: {
            eventType: 'order.cancelled',
            data: {
              orderId: current.id,
              checkoutId: payment.checkoutId,
              userId: payment.userId,
              reason: payment.reason
            }
          }
        };
      }

      if (current.status === 'paid') {
        return {
          action: 'ignore',
          reason: 'payment.failed ignored for a paid order (out-of-order or late webhook)',
          note: 'order remains paid; a payment.completed already won'
        };
      }

      return { action: 'ignore', reason: `payment outcome already applied (${current.status})` };
    }

    default:
      return { action: 'ignore', reason: `unhandled event ${eventType}` };
  }
}
