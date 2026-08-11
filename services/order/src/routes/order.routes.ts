import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import type { Redis } from 'ioredis';
import {
  AppError,
  authenticate,
  asyncHandler,
  env,
  fromCents,
  rateLimit
} from '@commerce/shared';
import { orderRepository as repo, type OrderRow } from '../repositories/order.repo';

const ORDER_ID_PARAM = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface OrderView {
  id: string;
  checkoutId: string;
  userId: string;
  status: string;
  totalAmountCents: number | null;
  totalAmount: string | null;
  currency: string | null;
  items: unknown;
  paymentId: string | null;
  paidAt: string | null;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
}

function toView(row: OrderRow): OrderView {
  return {
    id: row.id,
    checkoutId: row.checkout_id,
    userId: row.user_id,
    status: row.status,
    totalAmountCents: row.total_amount_cents,
    totalAmount: row.total_amount_cents !== null ? fromCents(row.total_amount_cents) : null,
    currency: row.currency,
    items: row.items,
    paymentId: row.payment_id,
    paidAt: row.paid_at,
    failureReason: row.failure_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export function orderRoutes(pool: Pool, redis: Redis): Router {
  const router = Router();
  router.use(authenticate());

  router.get(
    '/:id',
    rateLimit({ windowMs: env.RATE_LIMIT_WINDOW_MS, max: env.RATE_LIMIT_MAX, redis, keyPrefix: 'rl:order:get' }),
    asyncHandler(async (req: Request, res: Response) => {
      const { id } = req.params as { id: string };
      if (!ORDER_ID_PARAM.test(id)) {
        throw new AppError(422, 'Invalid order id', 'VALIDATION_ERROR');
      }
      const row = await repo.findById(pool, id);
      if (!row) throw new AppError(404, 'Order not found', 'ORDER_NOT_FOUND');
      if (row.user_id !== req.user!.sub) throw new AppError(403, 'Access denied', 'FORBIDDEN');
      res.json({ data: toView(row) });
    })
  );

  router.get(
    '/',
    rateLimit({ windowMs: env.RATE_LIMIT_WINDOW_MS, max: env.RATE_LIMIT_MAX, redis, keyPrefix: 'rl:order:list' }),
    asyncHandler(async (req: Request, res: Response) => {
      const userId = req.user!.sub;
      const page = Math.max(parseInt(String(req.query.page ?? '1'), 10) || 1, 1);
      const pageSize = Math.min(Math.max(parseInt(String(req.query.pageSize ?? '20'), 10) || 20, 1), 100);
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;

      const { rows, total } = await repo.findByUser(pool, userId, page, pageSize, status);
      res.json({ data: rows.map(toView), meta: { page, pageSize, total } });
    })
  );

  return router;
}
