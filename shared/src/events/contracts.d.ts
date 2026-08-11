import { z, type ZodTypeAny } from 'zod';
export declare const SERVICE_NAMES: readonly ["checkout-service", "payment-service", "order-service", "notification-service", "dead-letter-service", "gateway-provider"];
export type ServiceName = (typeof SERVICE_NAMES)[number];
export declare const EVENT_TYPES: readonly ["checkout.created", "payment.initiated", "payment.completed", "payment.failed", "order.created", "order.cancelled", "notification.sent"];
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
export declare const CART_ITEM_SCHEMA: z.ZodObject<{
    sku: z.ZodString;
    quantity: z.ZodNumber;
    unitPriceCents: z.ZodNumber;
    name: z.ZodString;
}, "strip", z.ZodTypeAny, {
    sku: string;
    quantity: number;
    unitPriceCents: number;
    name: string;
}, {
    sku: string;
    quantity: number;
    unitPriceCents: number;
    name: string;
}>;
export type CartItem = z.infer<typeof CART_ITEM_SCHEMA>;
export declare const SHIPPING_ADDRESS_SCHEMA: z.ZodObject<{
    name: z.ZodString;
    line1: z.ZodString;
    line2: z.ZodOptional<z.ZodString>;
    city: z.ZodString;
    state: z.ZodString;
    postalCode: z.ZodString;
    country: z.ZodString;
}, "strip", z.ZodTypeAny, {
    name: string;
    line1: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
    line2?: string | undefined;
}, {
    name: string;
    line1: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
    line2?: string | undefined;
}>;
export type ShippingAddress = z.infer<typeof SHIPPING_ADDRESS_SCHEMA>;
export declare const CHECKOUT_CREATED_DATA_V1: z.ZodObject<{
    checkoutId: z.ZodString;
    userId: z.ZodString;
    currency: z.ZodString;
    totalAmountCents: z.ZodNumber;
    items: z.ZodArray<z.ZodObject<{
        sku: z.ZodString;
        quantity: z.ZodNumber;
        unitPriceCents: z.ZodNumber;
        name: z.ZodString;
    }, "strip", z.ZodTypeAny, {
        sku: string;
        quantity: number;
        unitPriceCents: number;
        name: string;
    }, {
        sku: string;
        quantity: number;
        unitPriceCents: number;
        name: string;
    }>, "many">;
    shippingAddress: z.ZodObject<{
        name: z.ZodString;
        line1: z.ZodString;
        line2: z.ZodOptional<z.ZodString>;
        city: z.ZodString;
        state: z.ZodString;
        postalCode: z.ZodString;
        country: z.ZodString;
    }, "strip", z.ZodTypeAny, {
        name: string;
        line1: string;
        city: string;
        state: string;
        postalCode: string;
        country: string;
        line2?: string | undefined;
    }, {
        name: string;
        line1: string;
        city: string;
        state: string;
        postalCode: string;
        country: string;
        line2?: string | undefined;
    }>;
    expiresAt: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    checkoutId: string;
    userId: string;
    currency: string;
    totalAmountCents: number;
    items: {
        sku: string;
        quantity: number;
        unitPriceCents: number;
        name: string;
    }[];
    shippingAddress: {
        name: string;
        line1: string;
        city: string;
        state: string;
        postalCode: string;
        country: string;
        line2?: string | undefined;
    };
    expiresAt?: string | undefined;
}, {
    checkoutId: string;
    userId: string;
    currency: string;
    totalAmountCents: number;
    items: {
        sku: string;
        quantity: number;
        unitPriceCents: number;
        name: string;
    }[];
    shippingAddress: {
        name: string;
        line1: string;
        city: string;
        state: string;
        postalCode: string;
        country: string;
        line2?: string | undefined;
    };
    expiresAt?: string | undefined;
}>;
export type CheckoutCreatedData = z.infer<typeof CHECKOUT_CREATED_DATA_V1>;
export declare const PAYMENT_COMPLETED_DATA_V1: z.ZodObject<{
    paymentId: z.ZodString;
    checkoutId: z.ZodString;
    userId: z.ZodString;
    amountCents: z.ZodNumber;
    currency: z.ZodString;
    provider: z.ZodString;
    providerTransactionId: z.ZodString;
    paidAt: z.ZodString;
}, "strip", z.ZodTypeAny, {
    checkoutId: string;
    userId: string;
    currency: string;
    paymentId: string;
    amountCents: number;
    provider: string;
    providerTransactionId: string;
    paidAt: string;
}, {
    checkoutId: string;
    userId: string;
    currency: string;
    paymentId: string;
    amountCents: number;
    provider: string;
    providerTransactionId: string;
    paidAt: string;
}>;
export type PaymentCompletedData = z.infer<typeof PAYMENT_COMPLETED_DATA_V1>;
export declare const PAYMENT_FAILED_DATA_V1: z.ZodObject<{
    paymentId: z.ZodString;
    checkoutId: z.ZodString;
    userId: z.ZodString;
    amountCents: z.ZodNumber;
    currency: z.ZodString;
    provider: z.ZodString;
    reason: z.ZodString;
    failedAt: z.ZodString;
}, "strip", z.ZodTypeAny, {
    checkoutId: string;
    userId: string;
    currency: string;
    paymentId: string;
    amountCents: number;
    provider: string;
    reason: string;
    failedAt: string;
}, {
    checkoutId: string;
    userId: string;
    currency: string;
    paymentId: string;
    amountCents: number;
    provider: string;
    reason: string;
    failedAt: string;
}>;
export type PaymentFailedData = z.infer<typeof PAYMENT_FAILED_DATA_V1>;
export declare const ORDER_CREATED_DATA_V1: z.ZodObject<{
    orderId: z.ZodString;
    checkoutId: z.ZodString;
    userId: z.ZodString;
    status: z.ZodString;
    totalAmountCents: z.ZodNumber;
    currency: z.ZodString;
    items: z.ZodOptional<z.ZodArray<z.ZodObject<{
        sku: z.ZodString;
        quantity: z.ZodNumber;
        unitPriceCents: z.ZodNumber;
        name: z.ZodString;
    }, "strip", z.ZodTypeAny, {
        sku: string;
        quantity: number;
        unitPriceCents: number;
        name: string;
    }, {
        sku: string;
        quantity: number;
        unitPriceCents: number;
        name: string;
    }>, "many">>;
    paymentId: z.ZodOptional<z.ZodString>;
    createdAt: z.ZodString;
}, "strip", z.ZodTypeAny, {
    status: string;
    checkoutId: string;
    userId: string;
    currency: string;
    totalAmountCents: number;
    orderId: string;
    createdAt: string;
    items?: {
        sku: string;
        quantity: number;
        unitPriceCents: number;
        name: string;
    }[] | undefined;
    paymentId?: string | undefined;
}, {
    status: string;
    checkoutId: string;
    userId: string;
    currency: string;
    totalAmountCents: number;
    orderId: string;
    createdAt: string;
    items?: {
        sku: string;
        quantity: number;
        unitPriceCents: number;
        name: string;
    }[] | undefined;
    paymentId?: string | undefined;
}>;
export type OrderCreatedData = z.infer<typeof ORDER_CREATED_DATA_V1>;
export declare const ORDER_CANCELLED_DATA_V1: z.ZodObject<{
    orderId: z.ZodString;
    checkoutId: z.ZodString;
    userId: z.ZodString;
    reason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    checkoutId: string;
    userId: string;
    reason: string;
    orderId: string;
}, {
    checkoutId: string;
    userId: string;
    reason: string;
    orderId: string;
}>;
export type OrderCancelledData = z.infer<typeof ORDER_CANCELLED_DATA_V1>;
export declare const PAYMENT_INITIATED_DATA_V1: z.ZodObject<{
    paymentId: z.ZodString;
    checkoutId: z.ZodString;
    userId: z.ZodString;
    amountCents: z.ZodNumber;
    currency: z.ZodString;
    provider: z.ZodString;
    initiatedAt: z.ZodString;
}, "strip", z.ZodTypeAny, {
    checkoutId: string;
    userId: string;
    currency: string;
    paymentId: string;
    amountCents: number;
    provider: string;
    initiatedAt: string;
}, {
    checkoutId: string;
    userId: string;
    currency: string;
    paymentId: string;
    amountCents: number;
    provider: string;
    initiatedAt: string;
}>;
export type PaymentInitiatedData = z.infer<typeof PAYMENT_INITIATED_DATA_V1>;
/**
 * Registry of data payload schemas, keyed by event type, indexed by version.
 * `notification.sent` is reserved and intentionally has no producer schema.
 */
export declare const EVENT_DATA_VERSIONS: Record<string, readonly ZodTypeAny[]>;
export type EventDataMap = {
    'checkout.created': CheckoutCreatedData;
    'payment.initiated': PaymentInitiatedData;
    'payment.completed': PaymentCompletedData;
    'payment.failed': PaymentFailedData;
    'order.created': OrderCreatedData;
    'order.cancelled': OrderCancelledData;
    'notification.sent': never;
};
export declare function isKnownEventType(type: string): type is EventType;
