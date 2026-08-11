import { Router } from 'express';
import type { Pool } from 'pg';
import type { Redis } from 'ioredis';
import { authenticate, env, rateLimit, validateBody, validateParams, validateQuery } from '@commerce/shared';
import { createCheckoutController } from '../controllers/checkout.controller';
import { CheckoutService } from '../services/checkout.service';
import { CHECKOUT_ID_PARAM, CREATE_CHECKOUT_BODY, LIST_CHECKOUTS_QUERY } from '../schemas';

export function checkoutRoutes(pool: Pool, redis: Redis): Router {
  const router = Router();
  const service = new CheckoutService(pool);
  const controller = createCheckoutController(pool, redis, service);

  router.use(authenticate());

  router.post(
    '/',
    rateLimit({
      windowMs: env.RATE_LIMIT_WINDOW_MS,
      max: 30,
      redis,
      keyPrefix: 'rl:checkout:create'
    }),
    validateBody(CREATE_CHECKOUT_BODY),
    controller.create
  );

  router.get(
    '/',
    rateLimit({ windowMs: env.RATE_LIMIT_WINDOW_MS, max: env.RATE_LIMIT_MAX, redis, keyPrefix: 'rl:checkout:list' }),
    validateQuery(LIST_CHECKOUTS_QUERY),
    controller.list
  );

  router.get(
    '/:id',
    rateLimit({ windowMs: env.RATE_LIMIT_WINDOW_MS, max: env.RATE_LIMIT_MAX, redis, keyPrefix: 'rl:checkout:get' }),
    validateParams(CHECKOUT_ID_PARAM),
    controller.get
  );

  return router;
}
