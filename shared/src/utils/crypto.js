"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.safeEqual = safeEqual;
exports.hmacSha256Hex = hmacSha256Hex;
exports.signStripeLike = signStripeLike;
exports.verifyStripeLikeSignature = verifyStripeLikeSignature;
const node_crypto_1 = __importDefault(require("node:crypto"));
/** Constant-time string comparison to mitigate timing attacks. */
function safeEqual(a, b) {
    const bufA = Buffer.from(String(a));
    const bufB = Buffer.from(String(b));
    if (bufA.length !== bufB.length)
        return false;
    return node_crypto_1.default.timingSafeEqual(bufA, bufB);
}
function hmacSha256Hex(secret, payload) {
    return node_crypto_1.default.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}
/**
 * Stripe-style signature header: `t=<timestamp>,v1=<hmac>`.
 * The signed payload is `<timestamp>.<rawBody>` — the raw, un-parsed request body.
 */
function signStripeLike(secret, timestamp, rawBody) {
    const signature = hmacSha256Hex(secret, `${timestamp}.${rawBody}`);
    return `t=${timestamp},v1=${signature}`;
}
function verifyStripeLikeSignature(secret, rawBody, signatureHeader, toleranceSeconds) {
    if (!signatureHeader)
        return null;
    const parts = {};
    for (const pair of signatureHeader.split(',')) {
        const [key, ...rest] = pair.split('=');
        if (key && rest.length > 0)
            parts[key.trim()] = rest.join('=');
    }
    const timestamp = Number(parts.t);
    const expected = parts.v1;
    if (!Number.isFinite(timestamp) || !expected)
        return null;
    const now = Math.floor(Date.now() / 1000);
    if (Math.abs(now - timestamp) > toleranceSeconds)
        return null;
    const actual = hmacSha256Hex(secret, `${timestamp}.${rawBody}`);
    if (!safeEqual(actual, expected))
        return null;
    return { timestamp };
}
//# sourceMappingURL=crypto.js.map