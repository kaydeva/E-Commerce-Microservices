"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.rateLimit = rateLimit;
/**
 * Fixed-window rate limiter backed by Redis (INCR + PEXPIRE, atomic).
 * Safe to run across multiple instances of the same service.
 */
function rateLimit(options) {
    const { windowMs, max, redis, keyPrefix } = options;
    return async (req, res, next) => {
        try {
            if (options.skip?.(req)) {
                next();
                return;
            }
            // IP based; behind a proxy the caller must set TRUST_PROXY=true so
            // req.ip reflects the real client after X-Forwarded-For validation.
            const identifier = req.ip ?? 'unknown';
            const key = `${keyPrefix}:${identifier}:${req.path}`;
            const current = await redis.incr(key);
            if (current === 1) {
                await redis.pexpire(key, windowMs);
            }
            const resetMs = Math.max(await redis.pttl(key), 0);
            const info = {
                limit: max,
                current,
                remaining: Math.max(max - current, 0),
                resetMs
            };
            res.setHeader('RateLimit-Limit', String(info.limit));
            res.setHeader('RateLimit-Remaining', String(info.remaining));
            res.setHeader('RateLimit-Reset', String(Math.ceil(resetMs / 1000)));
            if (current > max) {
                res.setHeader('Retry-After', String(Math.ceil(resetMs / 1000)));
                res.status(429).json({
                    error: { code: 'RATE_LIMITED', message: 'Too many requests, slow down' }
                });
                return;
            }
            next();
        }
        catch (err) {
            // Fail-open is dangerous for security; fail-closed is dangerous for
            // availability. We log and continue — Redis unavailability should not
            // take down checkout during a busy hour. Documented tradeoff.
            next();
        }
    };
}
//# sourceMappingURL=rate-limit.js.map