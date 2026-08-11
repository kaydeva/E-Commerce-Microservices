import type { NextFunction, Request, RequestHandler, Response } from 'express';
export type AsyncRoute = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;
export declare function asyncHandler(fn: AsyncRoute): RequestHandler;
export interface ApiErrorResponse {
    error: {
        code: string;
        message: string;
        details?: unknown;
    };
    requestId: string;
}
export declare function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void;
export declare function notFoundHandler(req: Request, res: Response): void;
/** Ensures the caller never forgets the final error handler in the pipeline. */
export declare function installErrorHandlers(app: Parameters<typeof errorHandler>[0] extends never ? never : any): void;
