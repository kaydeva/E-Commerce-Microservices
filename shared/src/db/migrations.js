"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.runMigrations = runMigrations;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const logger_1 = require("../logger");
const errors_1 = require("../utils/errors");
/**
 * Minimal, dependency-free migration runner. Each service keeps its own
 * `migrations/` folder of plain `.sql` files named `NNNN_description.sql`.
 * Files are applied in lexical order and recorded in `schema_migrations`.
 */
async function runMigrations(pool, migrationsDir) {
    if (!node_fs_1.default.existsSync(migrationsDir)) {
        logger_1.logger.warn({ dir: migrationsDir }, 'migrations directory not found, skipping');
        return;
    }
    await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
    const files = node_fs_1.default
        .readdirSync(migrationsDir)
        .filter((f) => f.endsWith('.sql'))
        .sort();
    const client = await pool.connect();
    try {
        for (const file of files) {
            const applied = await client.query('SELECT 1 FROM schema_migrations WHERE version = $1', [file]);
            if (applied.rowCount && applied.rowCount > 0) {
                logger_1.logger.debug({ file }, 'migration already applied, skipping');
                continue;
            }
            const sql = node_fs_1.default.readFileSync(node_path_1.default.join(migrationsDir, file), 'utf8');
            try {
                await client.query('BEGIN');
                await client.query(sql);
                await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
                await client.query('COMMIT');
                logger_1.logger.info({ file }, 'migration applied');
            }
            catch (err) {
                await client.query('ROLLBACK');
                throw new Error(`Migration ${file} failed: ${(0, errors_1.getErrorMessage)(err)}`);
            }
        }
    }
    finally {
        client.release();
    }
}
//# sourceMappingURL=migrations.js.map