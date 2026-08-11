"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.signAccessToken = signAccessToken;
exports.verifyAccessToken = verifyAccessToken;
exports.extractBearerToken = extractBearerToken;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const config_1 = require("../config");
const errors_1 = require("../utils/errors");
const algorithm = 'HS256';
function signAccessToken(claims) {
    const options = {
        algorithm,
        issuer: config_1.env.JWT_ISSUER,
        audience: config_1.env.JWT_AUDIENCE,
        expiresIn: config_1.env.JWT_EXPIRES_IN
    };
    return jsonwebtoken_1.default.sign(claims, config_1.env.JWT_SECRET, options);
}
function verifyAccessToken(token) {
    try {
        const payload = jsonwebtoken_1.default.verify(token, config_1.env.JWT_SECRET, {
            algorithms: [algorithm],
            issuer: config_1.env.JWT_ISSUER,
            audience: config_1.env.JWT_AUDIENCE
        });
        if (!payload.sub || typeof payload.sub !== 'string') {
            throw new errors_1.AppError(401, 'Token missing subject', 'INVALID_TOKEN');
        }
        return {
            sub: payload.sub,
            email: typeof payload.email === 'string' ? payload.email : undefined,
            role: typeof payload.role === 'string' ? payload.role : undefined
        };
    }
    catch (err) {
        if (err instanceof errors_1.AppError)
            throw err;
        throw new errors_1.AppError(401, 'Invalid or expired token', 'INVALID_TOKEN');
    }
}
function extractBearerToken(authorization) {
    if (!authorization)
        throw new errors_1.AppError(401, 'Missing Authorization header', 'MISSING_TOKEN');
    const [scheme, token] = authorization.split(' ');
    if (scheme !== 'Bearer' || !token) {
        throw new errors_1.AppError(401, 'Malformed Authorization header', 'MALFORMED_TOKEN');
    }
    return token;
}
//# sourceMappingURL=jwt.js.map