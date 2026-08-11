"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.logger = void 0;
const pino_1 = __importDefault(require("pino"));
const config_1 = require("./config");
const isTest = process.env.NODE_ENV === 'test';
exports.logger = (0, pino_1.default)({
    level: isTest ? 'silent' : config_1.env.LOG_LEVEL,
    base: { service: config_1.env.SERVICE_NAME },
    formatters: {
        level: (label) => ({ level: label })
    },
    transport: !isTest && config_1.env.LOG_PRETTY === 'true'
        ? {
            target: 'pino-pretty',
            options: { colorize: true, translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname,service' }
        }
        : undefined
});
//# sourceMappingURL=logger.js.map