import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { isAppError, getErrorMessage } from './errors';
import { logger } from '../logger';

export type AsyncRoute = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;

export function asyncHandler(fn: AsyncRoute): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  requestId: string;
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const requestId = (req.headers['x-request-id'] as string) ?? 'unknown';

  if (isAppError(err)) {
    res.status(err.statusCode).json({
      error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
      requestId
    });
    return;
  }

  logger.error(
    { requestId, path: req.path, method: req.method, message: getErrorMessage(err), stack: err instanceof Error ? err.stack : undefined },
    'Unhandled error'
  );

  const status = 500;
  const body: ApiErrorResponse = {
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' },
    requestId
  };
  res.status(status).json(body);
}

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    error: { code: 'NOT_FOUND', message: `Route ${req.method} ${req.originalUrl} not found` }
  });
}

/** Ensures the caller never forgets the final error handler in the pipeline. */
export function installErrorHandlers(app: Parameters<typeof errorHandler>[0] extends never ? never : any): void {
  app.use(notFoundHandler as RequestHandler);
  app.use(errorHandler);
}
