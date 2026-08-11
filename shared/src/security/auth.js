"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.authenticate = authenticate;
exports.requireRole = requireRole;
const errors_1 = require("../utils/errors");
const jwt_1 = require("./jwt");
function authenticate() {
    return (req, _res, next) => {
        try {
            const token = (0, jwt_1.extractBearerToken)(req.headers.authorization);
            req.user = (0, jwt_1.verifyAccessToken)(token);
            next();
        }
        catch (err) {
            next(err);
        }
    };
}
function requireRole(...roles) {
    return (req, _res, next) => {
        if (!req.user) {
            next(new errors_1.UnauthorizedError('Authentication required'));
            return;
        }
        if (!roles.includes(req.user.role ?? '')) {
            next(new errors_1.ForbiddenError('Insufficient permissions'));
            return;
        }
        next();
    };
}
//# sourceMappingURL=auth.js.map