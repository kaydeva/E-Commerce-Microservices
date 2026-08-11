import type { NextFunction, Request, RequestHandler, Response } from 'express';

declare global {
  namespace Express {
    interface Request {
      rawBody?: string;
    }
  }
}

/**
 * Captures the raw body BEFORE any JSON parsing so webhook signature
 * verification can recompute the HMAC over the exact bytes the provider sent.
 */
export function captureRawBody(): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      req.rawBody = Buffer.concat(chunks).toString('utf8');
      next();
    });
    req.on('error', next);
  };
}
