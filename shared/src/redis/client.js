"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.RedisClient = void 0;
const ioredis_1 = __importDefault(require("ioredis"));
const config_1 = require("../config");
const logger_1 = require("../logger");
class RedisClient {
    url;
    client = null;
    constructor(url = config_1.env.REDIS_URL) {
        this.url = url;
    }
    async connect() {
        if (this.client)
            return this.client;
        const client = new ioredis_1.default(this.url, {
            maxRetriesPerRequest: 3,
            enableReadyCheck: true,
            lazyConnect: true
        });
        client.on('error', (err) => {
            logger_1.logger.error({ err: err.message }, 'Redis error');
        });
        client.on('connect', () => logger_1.logger.info('Redis connected'));
        await client.connect();
        this.client = client;
        return client;
    }
    get instance() {
        return this.client;
    }
}
exports.RedisClient = RedisClient;
//# sourceMappingURL=client.js.map