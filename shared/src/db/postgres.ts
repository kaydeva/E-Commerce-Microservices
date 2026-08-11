import { Pool, type PoolClient, type PoolConfig } from 'pg';
import { env } from '../config';
import { logger } from '../logger';

export type { Pool, PoolClient };

export interface DbConfig {
  connectionString: string;
  ssl?: boolean;
  max?: number;
}

export function createPool(config?: Partial<DbConfig>): Pool {
  const poolConfig: PoolConfig = {
    connectionString: config?.connectionString ?? env.DATABASE_URL,
    max: config?.max ?? 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    ssl: config?.ssl ?? env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined
  };

  const pool = new Pool(poolConfig);

  pool.on('error', (err) => {
    logger.error({ err: err.message }, 'Unexpected error on idle PostgreSQL client');
  });

  return pool;
}
