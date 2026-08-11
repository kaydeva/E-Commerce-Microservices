import type { Pool } from 'pg';
/**
 * Minimal, dependency-free migration runner. Each service keeps its own
 * `migrations/` folder of plain `.sql` files named `NNNN_description.sql`.
 * Files are applied in lexical order and recorded in `schema_migrations`.
 */
export declare function runMigrations(pool: Pool, migrationsDir: string): Promise<void>;
