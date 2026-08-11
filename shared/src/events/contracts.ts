import { z, type ZodTypeAny } from 'zod';

export const SERVICE_NAMES = [
  'checkout-service',
  'payment-service',
  'order-service',
  'notification-service',
  'dead-letter-service',
  'gateway-provider'
] as const;

export type ServiceName = (typeof SERVICE_NAMES)[number];

export const EVENT_TYPES = [
  'checkout.created',
  'payment.initiated',
  'payment.completed',
  'payment.failed',
  'order.created',
  'order.cancelled',
  'notification.sent'
] as const;

export type EventType = (typeof EVENT_TYPES)[number];

/**
 * Event versioning strategy:
 * - `eventVersion` is a positive integer carried on every event.
 * - Consumers accept events whose major version they understand; a mismatch
 *   (higher than known) is treated as a poison message and dead-lettered so a
 *   human can upgrade the consumer.
 * - The schema for every version is registered below (Zod), acting as the
 *   local schema registry. New non-breaking fields bump the version number
 *   and keep a Zod union so old messages still parse.
 */

export const CART_ITEM_SCHEMA = z.object({
  sku: z.string().min(1).max(64),
  quantity: z.number().int().min(1).max(1000),
  unitPriceCents: z.number().int().nonnegative(),
  name: z.string().min(1).max(255)
});
export type CartItem = z.infer<typeof CART_ITEM_SCHEMA>;

export const SHIPPING_ADDRESS_SCHEMA = z.object({
  name: z.string().min(1).max(255),
  line1: z.string().min(1).max(255),
  line2: z.string().max(255).optional(),
  city: z.string().min(1).max(255),
  state: z.string().min(1).max(255),
  postalCode: z.string().min(1).max(20),
  country: z.string().length(2).toUpperCase()
});
export type ShippingAddress = z.infer<typeof SHIPPING_ADDRESS_SCHEMA>;

export const CHECKOUT_CREATED_DATA_V1 = z.object({
  checkoutId: z.string().uuid(),
  userId: z.string().uuid(),
  currency: z.string().length(3).toUpperCase(),
  totalAmountCents: z.number().int().nonnegative(),
  items: z.array(CART_ITEM_SCHEMA).min(1),
  shippingAddress: SHIPPING_ADDRESS_SCHEMA,
  expiresAt: z.string().datetime().optional()
});
export type CheckoutCreatedData = z.infer<typeof CHECKOUT_CREATED_DATA_V1>;

export const PAYMENT_COMPLETED_DATA_V1 = z.object({
  paymentId: z.string().uuid(),
  checkoutId: z.string().uuid(),
  userId: z.string().uuid(),
  amountCents: z.number().int().nonnegative(),
  currency: z.string().length(3).toUpperCase(),
  provider: z.string().min(1).max(64),
  providerTransactionId: z.string().min(1).max(255),
  paidAt: z.string().datetime()
});
export type PaymentCompletedData = z.infer<typeof PAYMENT_COMPLETED_DATA_V1>;

export const PAYMENT_FAILED_DATA_V1 = z.object({
  paymentId: z.string().uuid(),
  checkoutId: z.string().uuid(),
  userId: z.string().uuid(),
  amountCents: z.number().int().nonnegative(),
  currency: z.string().length(3).toUpperCase(),
  provider: z.string().min(1).max(64),
  reason: z.string().min(1).max(1000),
  failedAt: z.string().datetime()
});
export type PaymentFailedData = z.infer<typeof PAYMENT_FAILED_DATA_V1>;

export const ORDER_CREATED_DATA_V1 = z.object({
  orderId: z.string().uuid(),
  checkoutId: z.string().uuid(),
  userId: z.string().uuid(),
  status: z.string().min(1).max(32),
  totalAmountCents: z.number().int().nonnegative(),
  currency: z.string().length(3).toUpperCase(),
  items: z.array(CART_ITEM_SCHEMA).optional(),
  paymentId: z.string().uuid().optional(),
  createdAt: z.string().datetime()
});
export type OrderCreatedData = z.infer<typeof ORDER_CREATED_DATA_V1>;

export const ORDER_CANCELLED_DATA_V1 = z.object({
  orderId: z.string().uuid(),
  checkoutId: z.string().uuid(),
  userId: z.string().uuid(),
  reason: z.string().min(1).max(1000)
});
export type OrderCancelledData = z.infer<typeof ORDER_CANCELLED_DATA_V1>;

export const PAYMENT_INITIATED_DATA_V1 = z.object({
  paymentId: z.string().uuid(),
  checkoutId: z.string().uuid(),
  userId: z.string().uuid(),
  amountCents: z.number().int().nonnegative(),
  currency: z.string().length(3).toUpperCase(),
  provider: z.string().min(1).max(64),
  initiatedAt: z.string().datetime()
});
export type PaymentInitiatedData = z.infer<typeof PAYMENT_INITIATED_DATA_V1>;

/**
 * Registry of data payload schemas, keyed by event type, indexed by version.
 * `notification.sent` is reserved and intentionally has no producer schema.
 */
export const EVENT_DATA_VERSIONS: Record<string, readonly ZodTypeAny[]> = {
  'checkout.created': [CHECKOUT_CREATED_DATA_V1],
  'payment.initiated': [PAYMENT_INITIATED_DATA_V1],
  'payment.completed': [PAYMENT_COMPLETED_DATA_V1],
  'payment.failed': [PAYMENT_FAILED_DATA_V1],
  'order.created': [ORDER_CREATED_DATA_V1],
  'order.cancelled': [ORDER_CANCELLED_DATA_V1]
};

export type EventDataMap = {
  'checkout.created': CheckoutCreatedData;
  'payment.initiated': PaymentInitiatedData;
  'payment.completed': PaymentCompletedData;
  'payment.failed': PaymentFailedData;
  'order.created': OrderCreatedData;
  'order.cancelled': OrderCancelledData;
  'notification.sent': never;
};

export function isKnownEventType(type: string): type is EventType {
  return (EVENT_TYPES as readonly string[]).includes(type);
}
