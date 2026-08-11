import type { RequestHandler } from 'express';
/**
 * Captures the raw body BEFORE any JSON parsing so webhook signature
 * verification can recompute the HMAC over the exact bytes the provider sent.
 */
export declare function captureRawBody(): RequestHandler;
