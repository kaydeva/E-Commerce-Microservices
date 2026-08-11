"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.asyncHandler = asyncHandler;
exports.errorHandler = errorHandler;
exports.notFoundHandler = notFoundHandler;
exports.installErrorHandlers = installErrorHandlers;
const errors_1 = require("./errors");
const logger_1 = require("../logger");
function asyncHandler(fn) {
    return (req, res, next) => {
        fn(req, res, next).catch(next);
    };
}
function errorHandler(err, req, res, _next) {
    const requestId = req.headers['x-request-id'] ?? 'unknown';
    if ((0, errors_1.isAppError)(err)) {
        res.status(err.statusCode).json({
            error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
            requestId
        });
        return;
    }
    logger_1.logger.error({ requestId, path: req.path, method: req.method, message: (0, errors_1.getErrorMessage)(err), stack: err instanceof Error ? err.stack : undefined }, 'Unhandled error');
    const status = 500;
    const body = {
        error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' },
        requestId
    };
    res.status(status).json(body);
}
function notFoundHandler(req, res) {
    res.status(404).json({
        error: { code: 'NOT_FOUND', message: `Route ${req.method} ${req.originalUrl} not found` }
    });
}
/** Ensures the caller never forgets the final error handler in the pipeline. */
function installErrorHandlers(app) {
    app.use(notFoundHandler);
    app.use(errorHandler);
}
//# sourceMappingURL=http.js.map