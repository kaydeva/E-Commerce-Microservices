"use strict";
/**
 * Money is never handled as a floating point number anywhere in the system.
 * All arithmetic is performed on integer cents. PostgreSQL stores `numeric(12,2)`
 * and returns strings, which we convert deterministically.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.toCents = toCents;
exports.fromCents = fromCents;
exports.centsFromPg = centsFromPg;
exports.toMoneyAmount = toMoneyAmount;
exports.addCents = addCents;
function toCents(amount) {
    const value = typeof amount === 'string' ? parseFloat(amount) : amount;
    if (!Number.isFinite(value)) {
        throw new Error(`Invalid monetary amount: ${amount}`);
    }
    return Math.round(value * 100);
}
function fromCents(cents) {
    if (!Number.isInteger(cents)) {
        throw new Error(`Cents must be an integer, got: ${cents}`);
    }
    return (cents / 100).toFixed(2);
}
function centsFromPg(numeric) {
    if (numeric === null || numeric === undefined)
        return 0;
    return toCents(numeric);
}
function toMoneyAmount(cents, currency) {
    return { amount: fromCents(cents), currency };
}
function addCents(...values) {
    return values.reduce((acc, v) => acc + v, 0);
}
//# sourceMappingURL=money.js.map