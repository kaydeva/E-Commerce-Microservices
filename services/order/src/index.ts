import path from 'node:path';
import { createPool, env, EventBus, logger, OutboxRelay, RedisClient, runMigrations } from '@commerce/shared';
import { createApp } from './app';
import { registerOrderConsumers } from './consumers/order.consumer';

const MIGRATIONS_DIR = path.resolve(__dirname, '..', 'migrations');

async function main(): Promise<void> {
  const pool = createPool();
  await runMigrations(pool, MIGRATIONS_DIR);

  const redisClient = new RedisClient();
  const redis = await redisClient.connect();

  const bus = new EventBus(env.RABBITMQ_URL);
  await bus.connect();

  // Order events (order.created / order.cancelled) are emitted via outbox.
  const outbox = new OutboxRelay(pool, bus);
  await outbox.start();

  await registerOrderConsumers(pool, bus);

  const app = createApp(pool, redis);
  const server = app.listen(env.PORT, () => {
    logger.info(`order-service listening on :${env.PORT}`);
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'shutting down');
    server.close();
    await bus.close();
    await redisClient.instance?.quit();
    await pool.end();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  logger.fatal({ err: err instanceof Error ? err.message : err }, 'order-service failed to start');
  process.exit(1);
});
