export declare class AppError extends Error {
    readonly statusCode: number;
    readonly code: string;
    readonly details?: unknown | undefined;
    constructor(statusCode: number, message: string, code: string, details?: unknown | undefined);
}
export declare class NotFoundError extends AppError {
    constructor(message?: string);
}
export declare class ConflictError extends AppError {
    constructor(message?: string);
}
export declare class UnauthorizedError extends AppError {
    constructor(message?: string);
}
export declare class ForbiddenError extends AppError {
    constructor(message?: string);
}
export declare class ValidationError extends AppError {
    constructor(message: string, details?: unknown);
}
export declare function isAppError(err: unknown): err is AppError;
export declare function getErrorMessage(err: unknown): string;
export declare function assertNever(x: never): never;
export declare const safeLogError: (err: unknown, context?: Record<string, unknown>) => void;
