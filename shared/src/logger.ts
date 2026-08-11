import pino from 'pino';
import { env } from './config';

const isTest = process.env.NODE_ENV === 'test';

export const logger = pino({
  level: isTest ? 'silent' : env.LOG_LEVEL,
  base: { service: env.SERVICE_NAME },
  formatters: {
    level: (label) => ({ level: label })
  },
  transport:
    !isTest && env.LOG_PRETTY === 'true'
      ? {
          target: 'pino-pretty',
          options: { colorize: true, translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname,service' }
        }
      : undefined
});

export type Logger = typeof logger;
