import type { Pool } from 'pg';
import type { Redis } from 'ioredis';
import express from 'express';
import helmet from 'helmet';
import { captureRawBody, corsMiddleware, errorHandler, notFoundHandler, trustProxySetting } from '@commerce/shared';
import { orderRoutes } from './routes/order.routes';

export function createApp(pool: Pool, redis: Redis): express.Express {
  const app = express();

  app.disable('x-powered-by');
  if (trustProxySetting()) {
    app.set('trust proxy', 1);
  }

  app.use(helmet());
  app.use(corsMiddleware());
  app.use(captureRawBody());
  app.use(express.json({ limit: '32kb', strict: true }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'order-service', time: new Date().toISOString() });
  });

  app.use('/api/v1/orders', orderRoutes(pool, redis));

  app.use(notFoundHandler as express.RequestHandler);
  app.use(errorHandler);

  return app;
}
