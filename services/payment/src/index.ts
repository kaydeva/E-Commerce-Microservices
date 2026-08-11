import path from 'node:path';
import { createPool, env, EventBus, logger, OutboxRelay, RedisClient, runMigrations } from '@commerce/shared';
import { createApp } from './app';

const MIGRATIONS_DIR = path.resolve(__dirname, '..', 'migrations');

async function main(): Promise<void> {
  const pool = createPool();
  await runMigrations(pool, MIGRATIONS_DIR);

  const redisClient = new RedisClient();
  const redis = await redisClient.connect();

  // Payment service publishes via the transactional outbox; it has no consumers.
  const bus = new EventBus(env.RABBITMQ_URL);
  await bus.connect();
  const outbox = new OutboxRelay(pool, bus);
  await outbox.start();

  const app = createApp(pool, redis);
  const server = app.listen(env.PORT, () => {
    logger.info(`payment-service listening on :${env.PORT}`);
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
  logger.fatal({ err: err instanceof Error ? err.message : err }, 'payment-service failed to start');
  process.exit(1);
});
