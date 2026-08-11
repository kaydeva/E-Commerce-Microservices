import { z } from 'zod';

export const STRIPE_WEBHOOK_EVENT = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  created: z.number().int(),
  data: z.object({
    object: z.object({
      id: z.string().min(1),
      amount: z.number().int().nonnegative(),
      currency: z.string().length(3),
      metadata: z
        .object({
          checkoutId: z.string().uuid().optional(),
          userId: z.string().uuid().optional()
        })
        .optional(),
      last_payment_error: z.object({ message: z.string().optional() }).optional()
    })
  })
});
export type StripeWebhookEvent = z.infer<typeof STRIPE_WEBHOOK_EVENT>;

export const INITIATE_PAYMENT_BODY = z
  .object({
    checkoutId: z.string().uuid(),
    userId: z.string().uuid(),
    amountCents: z.number().int().positive(),
    currency: z.string().length(3).toUpperCase()
  })
  .strict();
export type InitiatePaymentBody = z.infer<typeof INITIATE_PAYMENT_BODY>;
