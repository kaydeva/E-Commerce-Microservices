import Redis from 'ioredis';
import { env } from '../config';
import { logger } from '../logger';

export class RedisClient {
  private client: Redis | null = null;

  constructor(private readonly url: string = env.REDIS_URL) {}

  async connect(): Promise<Redis> {
    if (this.client) return this.client;
    const client = new Redis(this.url, {
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
      lazyConnect: true
    });

    client.on('error', (err) => {
      logger.error({ err: err.message }, 'Redis error');
    });
    client.on('connect', () => logger.info('Redis connected'));

    await client.connect();
    this.client = client;
    return client;
  }

  get instance(): Redis | null {
    return this.client;
  }
}
