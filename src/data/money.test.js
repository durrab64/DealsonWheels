import { describe, expect, it } from 'vitest';
import {
    CURRENCY,
    MINOR_UNITS_PER_MAJOR,
    createMoney,
    isValidMoney,
    addMoney,
    multiplyMoney,
    sumMoney,
    roundHalfUp,
    percentageOfMoney,
    majorStringToMinor,
    parsePKRDisplay,
    groupSouthAsian,
    formatMoney,
} from './money';

describe('money constants', () => {
    it('defines PKR as the currency with a minor-unit exponent of 2', () => {
        expect(CURRENCY).toBe('PKR');
        expect(MINOR_UNITS_PER_MAJOR).toBe(100);
    });
});

describe('createMoney / isValidMoney', () => {
    it('creates a valid PKR money value from integer paisa', () => {
        const money = createMoney(29999);
        expect(money).toEqual({ currency: 'PKR', amountMinor: 29999 });
        expect(isValidMoney(money)).toBe(true);
    });

    it('rejects non-integer amounts', () => {
        expect(() => createMoney(299.99)).toThrow();
    });

    it('rejects negative amounts', () => {
        expect(() => createMoney(-1)).toThrow();
    });

    it('rejects NaN, Infinity and unsafe integers', () => {
        expect(() => createMoney(NaN)).toThrow();
        expect(() => createMoney(Infinity)).toThrow();
        expect(() => createMoney(Number.MAX_SAFE_INTEGER + 1)).toThrow();
    });

    it('rejects non-PKR currencies', () => {
        expect(() => createMoney(100, 'USD')).toThrow();
    });

    it('rejects invalid money shapes', () => {
        expect(isValidMoney(null)).toBe(false);
        expect(isValidMoney({ currency: 'USD', amountMinor: 100 })).toBe(false);
        expect(isValidMoney({ currency: 'PKR', amountMinor: -1 })).toBe(false);
        expect(isValidMoney({ currency: 'PKR', amountMinor: 1.5 })).toBe(false);
    });
});

describe('addMoney / multiplyMoney / sumMoney', () => {
    it('adds two money values exactly in integer paisa', () => {
        expect(addMoney(createMoney(29999), createMoney(50999))).toEqual(
            createMoney(80998)
        );
    });

    it('multiplies money by an integer quantity exactly', () => {
        expect(multiplyMoney(createMoney(29999), 2)).toEqual(createMoney(59998));
    });

    it('sums a list of money values, returning zero for an empty list', () => {
        expect(sumMoney([])).toEqual(createMoney(0));
        expect(
            sumMoney([
                createMoney(29999),
                createMoney(50999),
                createMoney(20999),
            ])
        ).toEqual(createMoney(101997));
    });
});

describe('roundHalfUp / percentageOfMoney', () => {
    it('rounds half up at the paisa boundary', () => {
        // 1.5 -> 2, 1.4 -> 1, 2.5 -> 3
        expect(roundHalfUp(15, 10)).toBe(2);
        expect(roundHalfUp(14, 10)).toBe(1);
        expect(roundHalfUp(25, 10)).toBe(3);
    });

    it('applies a whole-number percentage rounded half-up to paisa', () => {
        // 29999 * 25 / 100 = 7499.75 -> 7500
        expect(percentageOfMoney(createMoney(29999), 25)).toEqual(
            createMoney(7500)
        );
        // 39999 * 10 / 100 = 3999.9 -> 4000
        expect(percentageOfMoney(createMoney(39999), 10)).toEqual(
            createMoney(4000)
        );
    });

    it('rejects invalid percentages', () => {
        expect(() => percentageOfMoney(createMoney(100), -1)).toThrow();
        expect(() => percentageOfMoney(createMoney(100), 101)).toThrow();
        expect(() => percentageOfMoney(createMoney(100), 1.5)).toThrow();
    });
});

describe('majorStringToMinor', () => {
    it('converts exact whole/fraction decimal strings to paisa', () => {
        expect(majorStringToMinor('399', '99')).toBe(39999);
        expect(majorStringToMinor('32200000', '00')).toBe(3220000000);
        expect(majorStringToMinor('0', '01')).toBe(1);
    });

    it('rejects invalid input', () => {
        expect(() => majorStringToMinor('abc')).toThrow();
        expect(() => majorStringToMinor('399', '999')).toThrow();
    });
});

describe('parsePKRDisplay', () => {
    it('parses known PKR display strings to integer paisa', () => {
        expect(parsePKRDisplay('Rs299.99').ok).toBe(true);
        expect(parsePKRDisplay('Rs299.99').money).toEqual(createMoney(29999));
        expect(parsePKRDisplay('Rs 32,20,000').money).toEqual(
            createMoney(322000000)
        );
        expect(parsePKRDisplay('Rs 1,26,00,000').money).toEqual(
            createMoney(1260000000)
        );
        expect(parsePKRDisplay('Rs0.01').money).toEqual(createMoney(1));
    });

    it('rejects USD and ambiguous amounts without guessing', () => {
        expect(parsePKRDisplay('$399.00').ok).toBe(false);
        expect(parsePKRDisplay('$399.00').reason).toBe('unsupported-currency');
        expect(parsePKRDisplay('399.99').ok).toBe(false);
        expect(parsePKRDisplay('399.99').reason).toBe('missing-currency');
        expect(parsePKRDisplay('Rs$1,200.50').ok).toBe(false);
        expect(parsePKRDisplay('Rs1,2,3').ok).toBe(false);
        expect(parsePKRDisplay('Rs1.234').ok).toBe(false);
        expect(parsePKRDisplay('').ok).toBe(false);
        expect(parsePKRDisplay(null).ok).toBe(false);
    });
});

describe('groupSouthAsian', () => {
    it('groups digits using South Asian grouping', () => {
        expect(groupSouthAsian('299')).toBe('299');
        expect(groupSouthAsian('125000')).toBe('1,25,000');
        expect(groupSouthAsian('12600000')).toBe('1,26,00,000');
        expect(groupSouthAsian('32200000')).toBe('3,22,00,000');
    });
});

describe('formatMoney', () => {
    it('formats catalog prices as Rs with paisa', () => {
        expect(formatMoney(createMoney(29999))).toBe('Rs 299.99');
        expect(formatMoney(createMoney(39999))).toBe('Rs 399.99');
    });

    it('formats whole rupees without a fractional part', () => {
        // 322000000 paisa = 3,220,000 rupees = Rs 32,20,000
        expect(formatMoney(createMoney(322000000))).toBe('Rs 32,20,000');
        expect(formatMoney(createMoney(1260000000))).toBe('Rs 1,26,00,000');
    });

    it('formats zero paisa without a fractional part', () => {
        expect(formatMoney(createMoney(0))).toBe('Rs 0');
    });

    it('never drops non-zero paisa', () => {
        expect(formatMoney(createMoney(10001))).toBe('Rs 100.01');
    });
});
