"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EVENT_DATA_VERSIONS = exports.PAYMENT_INITIATED_DATA_V1 = exports.ORDER_CANCELLED_DATA_V1 = exports.ORDER_CREATED_DATA_V1 = exports.PAYMENT_FAILED_DATA_V1 = exports.PAYMENT_COMPLETED_DATA_V1 = exports.CHECKOUT_CREATED_DATA_V1 = exports.SHIPPING_ADDRESS_SCHEMA = exports.CART_ITEM_SCHEMA = exports.EVENT_TYPES = exports.SERVICE_NAMES = void 0;
exports.isKnownEventType = isKnownEventType;
const zod_1 = require("zod");
exports.SERVICE_NAMES = [
    'checkout-service',
    'payment-service',
    'order-service',
    'notification-service',
    'dead-letter-service',
    'gateway-provider'
];
exports.EVENT_TYPES = [
    'checkout.created',
    'payment.initiated',
    'payment.completed',
    'payment.failed',
    'order.created',
    'order.cancelled',
    'notification.sent'
];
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
exports.CART_ITEM_SCHEMA = zod_1.z.object({
    sku: zod_1.z.string().min(1).max(64),
    quantity: zod_1.z.number().int().min(1).max(1000),
    unitPriceCents: zod_1.z.number().int().nonnegative(),
    name: zod_1.z.string().min(1).max(255)
});
exports.SHIPPING_ADDRESS_SCHEMA = zod_1.z.object({
    name: zod_1.z.string().min(1).max(255),
    line1: zod_1.z.string().min(1).max(255),
    line2: zod_1.z.string().max(255).optional(),
    city: zod_1.z.string().min(1).max(255),
    state: zod_1.z.string().min(1).max(255),
    postalCode: zod_1.z.string().min(1).max(20),
    country: zod_1.z.string().length(2).toUpperCase()
});
exports.CHECKOUT_CREATED_DATA_V1 = zod_1.z.object({
    checkoutId: zod_1.z.string().uuid(),
    userId: zod_1.z.string().uuid(),
    currency: zod_1.z.string().length(3).toUpperCase(),
    totalAmountCents: zod_1.z.number().int().nonnegative(),
    items: zod_1.z.array(exports.CART_ITEM_SCHEMA).min(1),
    shippingAddress: exports.SHIPPING_ADDRESS_SCHEMA,
    expiresAt: zod_1.z.string().datetime().optional()
});
exports.PAYMENT_COMPLETED_DATA_V1 = zod_1.z.object({
    paymentId: zod_1.z.string().uuid(),
    checkoutId: zod_1.z.string().uuid(),
    userId: zod_1.z.string().uuid(),
    amountCents: zod_1.z.number().int().nonnegative(),
    currency: zod_1.z.string().length(3).toUpperCase(),
    provider: zod_1.z.string().min(1).max(64),
    providerTransactionId: zod_1.z.string().min(1).max(255),
    paidAt: zod_1.z.string().datetime()
});
exports.PAYMENT_FAILED_DATA_V1 = zod_1.z.object({
    paymentId: zod_1.z.string().uuid(),
    checkoutId: zod_1.z.string().uuid(),
    userId: zod_1.z.string().uuid(),
    amountCents: zod_1.z.number().int().nonnegative(),
    currency: zod_1.z.string().length(3).toUpperCase(),
    provider: zod_1.z.string().min(1).max(64),
    reason: zod_1.z.string().min(1).max(1000),
    failedAt: zod_1.z.string().datetime()
});
exports.ORDER_CREATED_DATA_V1 = zod_1.z.object({
    orderId: zod_1.z.string().uuid(),
    checkoutId: zod_1.z.string().uuid(),
    userId: zod_1.z.string().uuid(),
    status: zod_1.z.string().min(1).max(32),
    totalAmountCents: zod_1.z.number().int().nonnegative(),
    currency: zod_1.z.string().length(3).toUpperCase(),
    items: zod_1.z.array(exports.CART_ITEM_SCHEMA).optional(),
    paymentId: zod_1.z.string().uuid().optional(),
    createdAt: zod_1.z.string().datetime()
});
exports.ORDER_CANCELLED_DATA_V1 = zod_1.z.object({
    orderId: zod_1.z.string().uuid(),
    checkoutId: zod_1.z.string().uuid(),
    userId: zod_1.z.string().uuid(),
    reason: zod_1.z.string().min(1).max(1000)
});
exports.PAYMENT_INITIATED_DATA_V1 = zod_1.z.object({
    paymentId: zod_1.z.string().uuid(),
    checkoutId: zod_1.z.string().uuid(),
    userId: zod_1.z.string().uuid(),
    amountCents: zod_1.z.number().int().nonnegative(),
    currency: zod_1.z.string().length(3).toUpperCase(),
    provider: zod_1.z.string().min(1).max(64),
    initiatedAt: zod_1.z.string().datetime()
});
/**
 * Registry of data payload schemas, keyed by event type, indexed by version.
 * `notification.sent` is reserved and intentionally has no producer schema.
 */
exports.EVENT_DATA_VERSIONS = {
    'checkout.created': [exports.CHECKOUT_CREATED_DATA_V1],
    'payment.initiated': [exports.PAYMENT_INITIATED_DATA_V1],
    'payment.completed': [exports.PAYMENT_COMPLETED_DATA_V1],
    'payment.failed': [exports.PAYMENT_FAILED_DATA_V1],
    'order.created': [exports.ORDER_CREATED_DATA_V1],
    'order.cancelled': [exports.ORDER_CANCELLED_DATA_V1]
};
function isKnownEventType(type) {
    return exports.EVENT_TYPES.includes(type);
}
//# sourceMappingURL=contracts.js.map