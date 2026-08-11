import path from 'node:path';
import { createPool, env, EventBus, logger, RedisClient, runMigrations } from '@commerce/shared';
import { createApp } from './app';
import { registerDeadLetterConsumer } from './consumers/dead-letter.consumer';
import { DqlRetryScheduler } from './services/retry-scheduler';

const MIGRATIONS_DIR = path.resolve(__dirname, '..', 'migrations');

async function main(): Promise<void> {
  const pool = createPool();
  await runMigrations(pool, MIGRATIONS_DIR);

  const redisClient = new RedisClient();
  const redis = await redisClient.connect();

  const bus = new EventBus(env.RABBITMQ_URL);
  await bus.connect();

  const scheduler = new DqlRetryScheduler(pool, bus);
  scheduler.start();
  await registerDeadLetterConsumer(pool, bus, scheduler);

  const app = createApp(pool, redis, scheduler);
  const server = app.listen(env.PORT, () => {
    logger.info(`dead-letter-service listening on :${env.PORT}`);
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'shutting down');
    server.close();
    scheduler.stop();
    await bus.close();
    await redisClient.instance?.quit();
    await pool.end();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  logger.fatal({ err: err instanceof Error ? err.message : err }, 'dead-letter-service failed to start');
  process.exit(1);
});
