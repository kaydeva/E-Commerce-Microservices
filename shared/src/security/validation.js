"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateBody = validateBody;
exports.validateQuery = validateQuery;
exports.validateParams = validateParams;
const errors_1 = require("../utils/errors");
function formatZodError(error) {
    const out = {};
    for (const issue of error.issues) {
        const key = issue.path.join('.') || '_root';
        out[key] = [...(out[key] ?? []), issue.message];
    }
    return out;
}
function validateBody(schema) {
    return (req, _res, next) => {
        const result = schema.safeParse(req.body);
        if (!result.success) {
            next(new errors_1.ValidationError('Request body validation failed', formatZodError(result.error)));
            return;
        }
        req.body = result.data;
        next();
    };
}
function validateQuery(schema) {
    return (req, _res, next) => {
        const result = schema.safeParse(req.query);
        if (!result.success) {
            next(new errors_1.ValidationError('Query validation failed', formatZodError(result.error)));
            return;
        }
        req.query = result.data;
        next();
    };
}
function validateParams(schema) {
    return (req, _res, next) => {
        const result = schema.safeParse(req.params);
        if (!result.success) {
            next(new errors_1.ValidationError('Path parameter validation failed', formatZodError(result.error)));
            return;
        }
        req.params = result.data;
        next();
    };
}
//# sourceMappingURL=validation.js.map