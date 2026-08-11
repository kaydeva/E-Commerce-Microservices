"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createPool = createPool;
const pg_1 = require("pg");
const config_1 = require("../config");
const logger_1 = require("../logger");
function createPool(config) {
    const poolConfig = {
        connectionString: config?.connectionString ?? config_1.env.DATABASE_URL,
        max: config?.max ?? 10,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 5_000,
        ssl: config?.ssl ?? config_1.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined
    };
    const pool = new pg_1.Pool(poolConfig);
    pool.on('error', (err) => {
        logger_1.logger.error({ err: err.message }, 'Unexpected error on idle PostgreSQL client');
    });
    return pool;
}
//# sourceMappingURL=postgres.js.map