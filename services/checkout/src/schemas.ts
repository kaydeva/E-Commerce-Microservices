import { z } from 'zod';

export const SHIPPING_ADDRESS_INPUT = z.object({
  name: z.string().min(1).max(255),
  line1: z.string().min(1).max(255),
  line2: z.string().max(255).optional(),
  city: z.string().min(1).max(255),
  state: z.string().min(1).max(255),
  postalCode: z.string().min(1).max(20),
  country: z.string().length(2).toUpperCase()
});

export const CREATE_CHECKOUT_BODY = z
  .object({
    items: z
      .array(
        z.object({
          sku: z.string().min(1).max(64),
          quantity: z.number().int().min(1).max(1000)
        })
      )
      .min(1)
      .max(100),
    currency: z.string().length(3).toUpperCase(),
    shippingAddress: SHIPPING_ADDRESS_INPUT
  })
  .strict();

export const CHECKOUT_ID_PARAM = z.object({ id: z.string().uuid() });

export const LIST_CHECKOUTS_QUERY = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    status: z.string().optional()
  })
  .strict();

export type CreateCheckoutBody = z.infer<typeof CREATE_CHECKOUT_BODY>;
