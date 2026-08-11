import { fromCents, toCents } from '../utils/money';

describe('money', () => {
  it('converts dollars to integer cents without float drift', () => {
    expect(toCents(19.99)).toBe(1999);
    expect(toCents('1234.56')).toBe(123456);
    expect(toCents(0)).toBe(0);
    expect(toCents(10)).toBe(1000);
  });

  it('rounds to nearest cent', () => {
    expect(toCents(19.995)).toBe(2000);
  });

  it('converts cents back to a deterministic dollar string', () => {
    expect(fromCents(1999)).toBe('19.99');
    expect(fromCents(0)).toBe('0.00');
    expect(fromCents(123456)).toBe('1234.56');
  });

  it('rejects non-numeric input', () => {
    expect(() => toCents('not-a-number')).toThrow();
    expect(() => fromCents(1.5)).toThrow();
  });
});
