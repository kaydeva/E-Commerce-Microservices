import fs from 'node:fs';
import path from 'node:path';
import type { Pool } from 'pg';
import { logger } from '../logger';
import { getErrorMessage } from '../utils/errors';

/**
 * Minimal, dependency-free migration runner. Each service keeps its own
 * `migrations/` folder of plain `.sql` files named `NNNN_description.sql`.
 * Files are applied in lexical order and recorded in `schema_migrations`.
 */
export async function runMigrations(pool: Pool, migrationsDir: string): Promise<void> {
  if (!fs.existsSync(migrationsDir)) {
    logger.warn({ dir: migrationsDir }, 'migrations directory not found, skipping');
    return;
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const client = await pool.connect();
  try {
    for (const file of files) {
      const applied = await client.query('SELECT 1 FROM schema_migrations WHERE version = $1', [file]);
      if (applied.rowCount && applied.rowCount > 0) {
        logger.debug({ file }, 'migration already applied, skipping');
        continue;
      }

      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
        await client.query('COMMIT');
        logger.info({ file }, 'migration applied');
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${getErrorMessage(err)}`);
      }
    }
      } finally {
    client.release();
  }
}
