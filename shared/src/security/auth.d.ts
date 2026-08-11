import type { RequestHandler } from 'express';
export declare function authenticate(): RequestHandler;
export declare function requireRole(...roles: string[]): RequestHandler;
