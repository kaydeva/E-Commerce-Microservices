"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.captureRawBody = captureRawBody;
/**
 * Captures the raw body BEFORE any JSON parsing so webhook signature
 * verification can recompute the HMAC over the exact bytes the provider sent.
 */
function captureRawBody() {
    return (req, _res, next) => {
        const chunks = [];
        req.on('data', (chunk) => chunks.push(chunk));
        req.on('end', () => {
            req.rawBody = Buffer.concat(chunks).toString('utf8');
            next();
        });
        req.on('error', next);
    };
}
//# sourceMappingURL=rawBody.js.map