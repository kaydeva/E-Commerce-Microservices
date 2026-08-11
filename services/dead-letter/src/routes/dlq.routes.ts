import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import type { Redis } from 'ioredis';
import { AppError, authenticate, asyncHandler, env, rateLimit, requireRole } from '@commerce/shared';
import { deadLetterRepository as repo } from '../repositories/dead-letter.repo';
import { DqlRetryScheduler } from '../services/retry-scheduler';

const UUID_PARAM = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function dlqRoutes(pool: Pool, redis: Redis, scheduler: DqlRetryScheduler): Router {
  const router = Router();
  router.use(authenticate(), requireRole('admin'));

  router.get(
    '/stats',
    rateLimit({ windowMs: env.RATE_LIMIT_WINDOW_MS, max: env.RATE_LIMIT_MAX, redis, keyPrefix: 'rl:dlq:stats' }),
    asyncHandler(async (_req: Request, res: Response) => {
      res.json({ data: await repo.stats(pool) });
    })
  );

  router.get(
    '/',
    rateLimit({ windowMs: env.RATE_LIMIT_WINDOW_MS, max: env.RATE_LIMIT_MAX, redis, keyPrefix: 'rl:dlq:list' }),
    asyncHandler(async (req: Request, res: Response) => {
      const page = Math.max(parseInt(String(req.query.page ?? '1'), 10) || 1, 1);
      const pageSize = Math.min(Math.max(parseInt(String(req.query.pageSize ?? '20'), 10) || 20, 1), 100);
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const eventType = typeof req.query.eventType === 'string' ? req.query.eventType : undefined;
      const { rows, total } = await repo.list(pool, page, pageSize, status, eventType);
      res.json({ data: rows, meta: { page, pageSize, total } });
    })
  );

  router.get(
    '/:id',
    rateLimit({ windowMs: env.RATE_LIMIT_WINDOW_MS, max: env.RATE_LIMIT_MAX, redis, keyPrefix: 'rl:dlq:get' }),
    asyncHandler(async (req: Request, res: Response) => {
      const { id } = req.params as { id: string };
      if (!UUID_PARAM.test(id)) throw new AppError(422, 'Invalid id', 'VALIDATION_ERROR');
      const row = await repo.findById(pool, id);
      if (!row) throw new AppError(404, 'Dead letter not found', 'DLQ_NOT_FOUND');
      res.json({ data: row });
    })
  );

  router.post(
    '/:id/replay',
    rateLimit({ windowMs: 60_000, max: 10, redis, keyPrefix: 'rl:dlq:replay' }),
    asyncHandler(async (req: Request, res: Response) => {
      const { id } = req.params as { id: string };
      if (!UUID_PARAM.test(id)) throw new AppError(422, 'Invalid id', 'VALIDATION_ERROR');
      const row = await scheduler.replayById(id);
      res.json({ data: row });
    })
  );

  router.post(
    '/:id/discard',
    rateLimit({ windowMs: 60_000, max: 10, redis, keyPrefix: 'rl:dlq:discard' }),
    asyncHandler(async (req: Request, res: Response) => {
      const { id } = req.params as { id: string };
      if (!UUID_PARAM.test(id)) throw new AppError(422, 'Invalid id', 'VALIDATION_ERROR');
      await repo.markDiscarded(pool, id);
      res.json({ data: { id, status: 'discarded' } });
    })
  );

  return router;
}
