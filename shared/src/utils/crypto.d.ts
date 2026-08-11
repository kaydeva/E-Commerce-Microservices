/** Constant-time string comparison to mitigate timing attacks. */
export declare function safeEqual(a: string, b: string): boolean;
export declare function hmacSha256Hex(secret: string, payload: string): string;
/**
 * Stripe-style signature header: `t=<timestamp>,v1=<hmac>`.
 * The signed payload is `<timestamp>.<rawBody>` — the raw, un-parsed request body.
 */
export declare function signStripeLike(secret: string, timestamp: number, rawBody: string): string;
export declare function verifyStripeLikeSignature(secret: string, rawBody: string, signatureHeader: string | undefined, toleranceSeconds: number): {
    timestamp: number;
} | null;
