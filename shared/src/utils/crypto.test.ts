import {
  hmacSha256Hex,
  safeEqual,
  signStripeLike,
  verifyStripeLikeSignature
} from '../utils/crypto';

describe('crypto / webhook signature verification', () => {
  const secret = 'whsec_super_secret_test_value';

  it('verifies a valid signature', () => {
    const body = '{"type":"payment_intent.succeeded"}';
    const header = signStripeLike(secret, Math.floor(Date.now() / 1000), body);
    const result = verifyStripeLikeSignature(secret, body, header, 300);
    expect(result).not.toBeNull();
  });

  it('rejects a tampered body', () => {
    const body = '{"type":"payment_intent.succeeded","amount":100}';
    const header = signStripeLike(secret, Math.floor(Date.now() / 1000), body);
    const tampered = '{"type":"payment_intent.succeeded","amount":999999}';
    expect(verifyStripeLikeSignature(secret, tampered, header, 300)).toBeNull();
  });

  it('rejects a signature with the wrong secret', () => {
    const body = '{"type":"payment_intent.succeeded"}';
    const header = signStripeLike(secret, Math.floor(Date.now() / 1000), body);
    expect(verifyStripeLikeSignature('wrong_secret', body, header, 300)).toBeNull();
  });

  it('rejects a stale (replayed) signature outside the tolerance window', () => {
    const body = '{"type":"payment_intent.succeeded"}';
    const oldTimestamp = Math.floor(Date.now() / 1000) - 3600;
    const header = signStripeLike(secret, oldTimestamp, body);
    expect(verifyStripeLikeSignature(secret, body, header, 300)).toBeNull();
  });

  it('rejects a missing signature header', () => {
    expect(verifyStripeLikeSignature(secret, '{}', undefined, 300)).toBeNull();
  });

  it('safeEqual is constant-time and correct', () => {
    expect(safeEqual('abc123', 'abc123')).toBe(true);
    expect(safeEqual('abc123', 'abc124')).toBe(false);
    expect(safeEqual('abc123', 'abc')).toBe(false);
    expect(hmacSha256Hex('k', 'payload')).toMatch(/^[0-9a-f]{64}$/);
  });
});
