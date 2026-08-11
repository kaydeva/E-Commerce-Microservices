import { Pool, type PoolClient } from 'pg';
export type { Pool, PoolClient };
export interface DbConfig {
    connectionString: string;
    ssl?: boolean;
    max?: number;
}
export declare function createPool(config?: Partial<DbConfig>): Pool;
