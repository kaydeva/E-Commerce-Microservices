"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.corsMiddleware = corsMiddleware;
exports.trustProxySetting = trustProxySetting;
const config_1 = require("../config");
/**
 * CORS policy. In production only the explicitly configured origins are
 * allowed; the default denies browser cross-origin calls from anywhere else.
 */
function corsMiddleware() {
    return (req, res, next) => {
        const origin = req.headers.origin;
        if (!origin) {
            res.setHeader('Access-Control-Allow-Origin', '*');
            next();
            return;
        }
        const allowed = config_1.corsOrigins.includes(origin);
        if (allowed) {
            res.setHeader('Access-Control-Allow-Origin', origin);
        }
        res.setHeader('Vary', 'Origin');
        if (req.method === 'OPTIONS') {
            res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,Idempotency-Key,X-Request-Id');
            res.setHeader('Access-Control-Max-Age', '86400');
            res.status(204).end();
            return;
        }
        next();
    };
}
function trustProxySetting() {
    return config_1.env.TRUST_PROXY === 'true';
}
//# sourceMappingURL=cors.js.map