"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.safeLogError = exports.ValidationError = exports.ForbiddenError = exports.UnauthorizedError = exports.ConflictError = exports.NotFoundError = exports.AppError = void 0;
exports.isAppError = isAppError;
exports.getErrorMessage = getErrorMessage;
exports.assertNever = assertNever;
const logger_1 = require("../logger");
class AppError extends Error {
    statusCode;
    code;
    details;
    constructor(statusCode, message, code, details) {
        super(message);
        this.statusCode = statusCode;
        this.code = code;
        this.details = details;
        this.name = 'AppError';
    }
}
exports.AppError = AppError;
class NotFoundError extends AppError {
    constructor(message = 'Resource not found') {
        super(404, message, 'NOT_FOUND');
    }
}
exports.NotFoundError = NotFoundError;
class ConflictError extends AppError {
    constructor(message = 'Resource conflict') {
        super(409, message, 'CONFLICT');
    }
}
exports.ConflictError = ConflictError;
class UnauthorizedError extends AppError {
    constructor(message = 'Unauthorized') {
        super(401, message, 'UNAUTHORIZED');
    }
}
exports.UnauthorizedError = UnauthorizedError;
class ForbiddenError extends AppError {
    constructor(message = 'Forbidden') {
        super(403, message, 'FORBIDDEN');
    }
}
exports.ForbiddenError = ForbiddenError;
class ValidationError extends AppError {
    constructor(message, details) {
        super(422, message, 'VALIDATION_ERROR', details);
    }
}
exports.ValidationError = ValidationError;
function isAppError(err) {
    return err instanceof AppError;
}
function getErrorMessage(err) {
    if (err instanceof Error)
        return err.message;
    if (typeof err === 'string')
        return err;
    return 'Unknown error';
}
function assertNever(x) {
    throw new Error(`Unexpected value: ${JSON.stringify(x)}`);
}
const safeLogError = (err, context = {}) => {
    logger_1.logger.error({ err: { message: getErrorMessage(err), stack: err instanceof Error ? err.stack : undefined }, ...context }, 'operation failed');
};
exports.safeLogError = safeLogError;
//# sourceMappingURL=errors.js.map