import crypto from 'node:crypto';

/** Constant-time string comparison to mitigate timing attacks. */
export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hmacSha256Hex(secret: string, payload: string): string {
  return crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

/**
 * Stripe-style signature header: `t=<timestamp>,v1=<hmac>`.
 * The signed payload is `<timestamp>.<rawBody>` — the raw, un-parsed request body.
 */
export function signStripeLike(secret: string, timestamp: number, rawBody: string): string {
  const signature = hmacSha256Hex(secret, `${timestamp}.${rawBody}`);
  return `t=${timestamp},v1=${signature}`;
}

export function verifyStripeLikeSignature(
  secret: string,
  rawBody: string,
  signatureHeader: string | undefined,
  toleranceSeconds: number
): { timestamp: number } | null {
  if (!signatureHeader) return null;

  const parts: Record<string, string> = {};
  for (const pair of signatureHeader.split(',')) {
    const [key, ...rest] = pair.split('=');
    if (key && rest.length > 0) parts[key.trim()] = rest.join('=');
  }

  const timestamp = Number(parts.t);
  const expected = parts.v1;
  if (!Number.isFinite(timestamp) || !expected) return null;

  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > toleranceSeconds) return null;

  const actual = hmacSha256Hex(secret, `${timestamp}.${rawBody}`);
  if (!safeEqual(actual, expected)) return null;

  return { timestamp };
}
