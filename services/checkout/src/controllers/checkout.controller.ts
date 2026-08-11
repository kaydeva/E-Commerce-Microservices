import type { Response, Request } from 'express';
import type { Pool } from 'pg';
import type { Redis } from 'ioredis';
import { asyncHandler } from '@commerce/shared';
import { CheckoutService } from '../services/checkout.service';
import type { CreateCheckoutBody } from '../schemas';

export function createCheckoutController(pool: Pool, redis: Redis, service: CheckoutService) {
  return {
    create: asyncHandler(async (req: Request, res: Response) => {
      const userId = req.user!.sub;
      const idempotencyKey = (req.headers['idempotency-key'] as string | undefined) ?? undefined;

      const { statusCode, body } = await service.create(userId, req.body as CreateCheckoutBody, {
        idempotencyKey,
        method: req.method,
        path: req.path,
        rawBody: req.rawBody ?? JSON.stringify(req.body)
      });

      res.status(statusCode).json({ data: body });
    }),

    get: asyncHandler(async (req: Request, res: Response) => {
      const userId = req.user!.sub;
      const checkoutId = req.params.id;

      const cacheKey = `co:${userId}:${checkoutId}`;
      const cached = await redis.get(cacheKey);
      if (cached) {
        res.setHeader('X-Cache', 'HIT');
        res.json({ data: JSON.parse(cached) });
        return;
      }

      const body = await service.get(userId, checkoutId);
      await redis.set(cacheKey, JSON.stringify(body), 'EX', 300);
      res.setHeader('X-Cache', 'MISS');
      res.json({ data: body });
    }),

    list: asyncHandler(async (req: Request, res: Response) => {
      const userId = req.user!.sub;
      const { page, pageSize, status } = req.query as unknown as { page: number; pageSize: number; status?: string };
      const result = await service.list(userId, page, pageSize, status);
      res.json({ data: result.data, meta: result.meta });
    })
  };
}
