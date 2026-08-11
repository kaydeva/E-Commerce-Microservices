"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.corsOrigins = exports.env = void 0;
require("dotenv/config");
const zod_1 = require("zod");
const envSchema = zod_1.z.object({
    NODE_ENV: zod_1.z.enum(['development', 'test', 'production']).default('development'),
    SERVICE_NAME: zod_1.z.string().default('commerce-service'),
    PORT: zod_1.z.coerce.number().int().positive().default(3001),
    LOG_LEVEL: zod_1.z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
    LOG_PRETTY: zod_1.z.enum(['true', 'false']).default('false'),
    DATABASE_URL: zod_1.z.string().min(1, 'DATABASE_URL is required'),
    RABBITMQ_URL: zod_1.z.string().min(1).default('amqp://commerce:commerce@rabbitmq:5672'),
    REDIS_URL: zod_1.z.string().min(1).default('redis://redis:6379'),
    DATABASE_SSL: zod_1.z.enum(['true', 'false']).default('false'),
    JWT_SECRET: zod_1.z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    JWT_ISSUER: zod_1.z.string().default('commerce'),
    JWT_AUDIENCE: zod_1.z.string().default('commerce-api'),
    JWT_EXPIRES_IN: zod_1.z.string().default('15m'),
    CORS_ORIGINS: zod_1.z.string().default('http://localhost:3000'),
    TRUST_PROXY: zod_1.z.enum(['true', 'false']).default('false'),
    RATE_LIMIT_WINDOW_MS: zod_1.z.coerce.number().int().positive().default(60_000),
    RATE_LIMIT_MAX: zod_1.z.coerce.number().int().positive().default(100),
    OUTBOX_POLL_MS: zod_1.z.coerce.number().int().positive().default(300),
    WEBHOOK_SECRET: zod_1.z.string().optional(),
    WEBHOOK_TOLERANCE_SECONDS: zod_1.z.coerce.number().int().positive().default(300),
    SMTP_TRANSPORT: zod_1.z.enum(['console', 'smtp']).default('console'),
    SMTP_HOST: zod_1.z.string().default('localhost'),
    SMTP_PORT: zod_1.z.coerce.number().int().default(1025),
    SMTP_USER: zod_1.z.string().default(''),
    SMTP_PASS: zod_1.z.string().default(''),
    NOTIFICATION_FROM: zod_1.z.string().email().default('no-reply@commerce.local'),
    NOTIFICATION_SMS_PROVIDER_URL: zod_1.z.string().default(''),
    DLQ_MAX_RETRIES: zod_1.z.coerce.number().int().positive().default(3),
    DLQ_RETRY_BASE_MS: zod_1.z.coerce.number().int().positive().default(10_000)
});
const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
    const issues = parsed.error.issues
        .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
        .join('\n');
    // eslint-disable-next-line no-console
    console.error(`[config] Invalid environment configuration:\n${issues}`);
    process.exit(1);
}
exports.env = parsed.data;
exports.corsOrigins = exports.env.CORS_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter((o) => o.length > 0);
//# sourceMappingURL=config.js.map