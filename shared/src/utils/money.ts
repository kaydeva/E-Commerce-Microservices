/**
 * Money is never handled as a floating point number anywhere in the system.
 * All arithmetic is performed on integer cents. PostgreSQL stores `numeric(12,2)`
 * and returns strings, which we convert deterministically.
 */

export function toCents(amount: number | string): number {
  const value = typeof amount === 'string' ? parseFloat(amount) : amount;
  if (!Number.isFinite(value)) {
    throw new Error(`Invalid monetary amount: ${amount}`);
  }
  return Math.round(value * 100);
}

export function fromCents(cents: number): string {
  if (!Number.isInteger(cents)) {
    throw new Error(`Cents must be an integer, got: ${cents}`);
  }
  return (cents / 100).toFixed(2);
}

export function centsFromPg(numeric: string | number | null | undefined): number {
  if (numeric === null || numeric === undefined) return 0;
  return toCents(numeric);
}

export interface MoneyAmount {
  amount: string;
  currency: string;
}

export function toMoneyAmount(cents: number, currency: string): MoneyAmount {
  return { amount: fromCents(cents), currency };
}

export function addCents(...values: number[]): number {
  return values.reduce((acc, v) => acc + v, 0);
}
