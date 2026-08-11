import type { Request, RequestHandler } from 'express';
import type { Redis } from 'ioredis';
export interface RateLimitOptions {
    windowMs: number;
    max: number;
    redis: Redis;
    /** Key prefix, e.g. `rl:checkout`. Include namespace to avoid collisions across services. */
    keyPrefix: string;
    skip?: (req: Request) => boolean;
}
/**
 * Fixed-window rate limiter backed by Redis (INCR + PEXPIRE, atomic).
 * Safe to run across multiple instances of the same service.
 */
export declare function rateLimit(options: RateLimitOptions): RequestHandler;
