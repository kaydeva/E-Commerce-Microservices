import { Router } from 'express';
import type { Pool } from 'pg';
import type { Redis } from 'ioredis';
import { authenticate, env, rateLimit, validateBody } from '@commerce/shared';
import { createPaymentController } from '../controllers/payment.controller';
import { createWebhookController } from '../controllers/webhook.controller';
import { PaymentService } from '../services/payment.service';
import { WebhookService } from '../services/webhook.service';
import { INITIATE_PAYMENT_BODY } from '../schemas';

export function paymentRoutes(pool: Pool, redis: Redis): Router {
  const router = Router();

  const webhookSecret = env.WEBHOOK_SECRET;
  if (!webhookSecret) {
    throw new Error('WEBHOOK_SECRET must be configured for the payment service');
  }
  const webhookService = new WebhookService(pool, webhookSecret, env.WEBHOOK_TOLERANCE_SECONDS);
  const paymentService = new PaymentService(pool);
  const paymentController = createPaymentController(paymentService);
  const webhookController = createWebhookController(webhookService);

  // Webhook endpoints are NOT JWT protected — the gateway authenticates via HMAC.
  router.post(
    '/webhooks/stripe',
    rateLimit({ windowMs: 60_000, max: 60, redis, keyPrefix: 'rl:webhook:stripe' }),
    webhookController.handle
  );

  router.post(
    '/initiate',
    authenticate(),
    rateLimit({ windowMs: env.RATE_LIMIT_WINDOW_MS, max: 30, redis, keyPrefix: 'rl:payment:initiate' }),
    validateBody(INITIATE_PAYMENT_BODY),
    paymentController.initiate
  );

  return router;
}
