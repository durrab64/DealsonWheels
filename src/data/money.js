/**
 * PKR money utilities.
 *
 * Money is always an integer number of paisa with an explicit currency code.
 * No monetary value is stored, summed, or persisted as a floating-point major
 * unit or as a formatted display string. Formatting is a view concern.
 */

export const CURRENCY = 'PKR';
export const CURRENCY_SYMBOL = 'Rs';
export const MINOR_UNITS_PER_MAJOR = 100;

const isSafeNonNegativeInteger = (value) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/**
 * Create a validated money value.
 *
 * @param {number} amountMinor integer paisa
 * @param {string} currency
 * @returns {{ currency: string, amountMinor: number }}
 */
export const createMoney = (amountMinor, currency = CURRENCY) => {
    if (currency !== CURRENCY) {
        throw new TypeError(`Unsupported currency: ${String(currency)}`);
    }
    if (!isSafeNonNegativeInteger(amountMinor)) {
        throw new TypeError('amountMinor must be a non-negative safe integer');
    }
    return Object.freeze({ currency, amountMinor });
};

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export const isValidMoney = (value) =>
    Boolean(value) &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    value.currency === CURRENCY &&
    isSafeNonNegativeInteger(value.amountMinor);

const assertMoney = (value) => {
    if (!isValidMoney(value)) {
        throw new TypeError('Invalid PKR money value');
    }
    return value;
};

/**
 * Exact integer addition.
 */
export const addMoney = (left, right) => {
    const a = assertMoney(left);
    const b = assertMoney(right);
    return createMoney(a.amountMinor + b.amountMinor);
};

/**
 * Exact integer multiplication by a non-negative integer quantity.
 */
export const multiplyMoney = (money, quantity) => {
    const value = assertMoney(money);
    if (!isSafeNonNegativeInteger(quantity)) {
        throw new TypeError('quantity must be a non-negative safe integer');
    }
    return createMoney(value.amountMinor * quantity);
};

/**
 * Sum money values. An empty list is zero PKR.
 */
export const sumMoney = (values) => {
    if (!Array.isArray(values)) {
        throw new TypeError('values must be an array');
    }
    return values.reduce(
        (total, value) => addMoney(total, value),
        createMoney(0)
    );
};

/**
 * Round a positive rational amount half-up to an integer.
 *
 * Used only where a conversion requires rounding, for example applying a
 * percentage discount. Monetary persistence still stores the resulting
 * integer paisa directly.
 */
export const roundHalfUp = (numerator, denominator) => {
    if (!isSafeNonNegativeInteger(numerator)) {
        throw new TypeError('numerator must be a non-negative safe integer');
    }
    if (!isSafeNonNegativeInteger(denominator) || denominator === 0) {
        throw new TypeError('denominator must be a positive safe integer');
    }
    return Math.floor(
        (numerator + Math.floor(denominator / 2)) / denominator
    );
};

/**
 * Apply a whole-number percentage, rounded half-up to the nearest paisa.
 */
export const percentageOfMoney = (money, percent) => {
    const value = assertMoney(money);
    if (
        !isSafeNonNegativeInteger(percent) ||
        percent > 100
    ) {
        throw new TypeError('percent must be a safe integer between 0 and 100');
    }
    return createMoney(roundHalfUp(value.amountMinor * percent, 100));
};

const toSafeMinor = (wholeDigits, fractionDigits = '') => {
    if (!/^\d+$/.test(wholeDigits)) {
        throw new TypeError('invalid whole-amount digits');
    }
    if (!/^\d{0,2}$/.test(fractionDigits)) {
        throw new TypeError('fraction must contain zero, one, or two digits');
    }

    const whole = Number(wholeDigits);
    if (!Number.isSafeInteger(whole)) {
        throw new TypeError('amount is too large');
    }

    const fraction = fractionDigits.padEnd(2, '0');
    const amountMinor = whole * 100 + Number(fraction);
    if (!Number.isSafeInteger(amountMinor)) {
        throw new TypeError('amount is too large');
    }
    return amountMinor;
};

/**
 * Convert an exact whole/fraction decimal string pair to integer paisa.
 *
 * This function accepts only digits, never a floating-point number and never
 * a formatted display string with a currency symbol.
 */
export const majorStringToMinor = (whole, fraction = '') =>
    toSafeMinor(String(whole), String(fraction));

/**
 * Parse a legacy PKR display string such as "Rs299.99" or "Rs 32,20,000".
 *
 * This is a compatibility parser for known, unambiguous legacy PKR values. It
 * never treats `$` as PKR, never accepts a bare number, and never guesses a
 * currency. Comma grouping is validated as digit groups, so South Asian and
 * Western grouping are both accepted without changing the numeric value.
 *
 * @param {unknown} formatted
 * @returns {{ ok: true, money: object } | { ok: false, reason: string }}
 */
export const parsePKRDisplay = (formatted) => {
    if (typeof formatted !== 'string') {
        return { ok: false, reason: 'not-a-string' };
    }

    const value = formatted.trim();
    if (!value) return { ok: false, reason: 'empty' };

    // A dollar sign denotes a non-PKR amount. 'Rs$...' is malformed rather
    // than a supported foreign currency.
    if (value.includes('$')) {
        if (/^Rs\s*\$/i.test(value)) {
            return { ok: false, reason: 'invalid' };
        }
        return { ok: false, reason: 'unsupported-currency' };
    }
    if (!/^Rs/i.test(value)) return { ok: false, reason: 'missing-currency' };

    const match = value.match(/^Rs\s*([0-9][0-9,]*)(?:\.([0-9]{1,2}))?$/i);
    if (!match) return { ok: false, reason: 'invalid' };

    const groups = match[1].split(',');
    if (!groups.every((group) => /^\d+$/.test(group))) {
        return { ok: false, reason: 'invalid' };
    }

    // South Asian grouping: the rightmost group must be three digits when
    // commas are present; intermediate groups must be two digits; the leading
    // group may be one or two digits. A lone group has no grouping constraint.
    if (groups.length > 1) {
        if (groups[groups.length - 1].length !== 3) {
            return { ok: false, reason: 'invalid' };
        }
        for (let g = 1; g < groups.length - 1; g++) {
            if (groups[g].length !== 2) {
                return { ok: false, reason: 'invalid' };
            }
        }
        if (groups[0].length < 1 || groups[0].length > 2) {
            return { ok: false, reason: 'invalid' };
        }
    }

    const whole = groups.join('');
    const fraction = match[2] || '';

    try {
        return { ok: true, money: createMoney(toSafeMinor(whole, fraction)) };
    } catch {
        return { ok: false, reason: 'invalid' };
    }
};

/**
 * Format an integer major-unit string using South Asian digit grouping:
 * 125000 -> "1,25,000"; 12600000 -> "1,26,00,000".
 */
export const groupSouthAsian = (majorDigits) => {
    const digits = String(majorDigits);
    if (!/^\d+$/.test(digits)) {
        throw new TypeError('majorDigits must contain only digits');
    }
    if (digits.length <= 3) return digits;

    const lastThree = digits.slice(-3);
    let rest = digits.slice(0, -3);
    const groups = [];

    while (rest.length > 2) {
        groups.unshift(rest.slice(-2));
        rest = rest.slice(0, -2);
    }
    if (rest) groups.unshift(rest);

    return `${groups.join(',')},${lastThree}`;
};

/**
 * Format PKR for display: "Rs 1,25,000" or "Rs 299.99".
 *
 * Whole amounts omit fractional zeros. Non-zero paisa always render two digits
 * so value is never silently dropped.
 */
export const formatMoney = (money) => {
    const value = assertMoney(money);
    const major = Math.floor(value.amountMinor / MINOR_UNITS_PER_MAJOR);
    const paisa = value.amountMinor % MINOR_UNITS_PER_MAJOR;
    const fraction = paisa === 0 ? '' : `.${String(paisa).padStart(2, '0')}`;
    return `${CURRENCY_SYMBOL} ${groupSouthAsian(major)}${fraction}`;
};
