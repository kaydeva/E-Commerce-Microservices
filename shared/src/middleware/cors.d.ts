import type { RequestHandler } from 'express';
/**
 * CORS policy. In production only the explicitly configured origins are
 * allowed; the default denies browser cross-origin calls from anywhere else.
 */
export declare function corsMiddleware(): RequestHandler;
export declare function trustProxySetting(): boolean;
