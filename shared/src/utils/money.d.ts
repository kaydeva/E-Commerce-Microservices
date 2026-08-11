/**
 * Money is never handled as a floating point number anywhere in the system.
 * All arithmetic is performed on integer cents. PostgreSQL stores `numeric(12,2)`
 * and returns strings, which we convert deterministically.
 */
export declare function toCents(amount: number | string): number;
export declare function fromCents(cents: number): string;
export declare function centsFromPg(numeric: string | number | null | undefined): number;
export interface MoneyAmount {
    amount: string;
    currency: string;
}
export declare function toMoneyAmount(cents: number, currency: string): MoneyAmount;
export declare function addCents(...values: number[]): number;
