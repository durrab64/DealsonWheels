import { describe, expect, it } from 'vitest';
import { mergeCartLines, MAX_QUANTITY_PER_ITEM } from './cartMerge';

const guest = (overrides = {}) => ({
  productId: 'parts-wheels-forged-alloy-wheels-18',
  source: 'catalog',
  quantity: 2,
  priceStatus: 'resolved',
  unitPrice: { currency: 'PKR', amountMinor: 29999 },
  name: 'Forged Alloy Wheels 18"',
  ...overrides,
});

const customer = (overrides = {}) => ({
  productId: 'parts-wheels-forged-alloy-wheels-18',
  source: 'catalog',
  quantity: 3,
  priceStatus: 'resolved',
  unitPrice: { currency: 'PKR', amountMinor: 29999 },
  name: 'Forged Alloy Wheels 18"',
  ...overrides,
});

describe('cartMerge MAX_QUANTITY_PER_ITEM', () => {
    it('is 99', () => {
        expect(MAX_QUANTITY_PER_ITEM).toBe(99);
    });
});

describe('mergeCartLines disjoint carts', () => {
    it('merges disjoint products without conflicts', () => {
        const { items, conflicts, summary } = mergeCartLines({
            guestItems: [guest({ productId: 'parts-wheels-forged-alloy-wheels-18', quantity: 2 })],
            customerItems: [customer({ productId: 'parts-wheels-chrome-racing-rims-19', quantity: 1 })],
        });

        expect(items).toHaveLength(2);
        expect(conflicts).toHaveLength(0);
        expect(summary.hasConflicts).toBe(false);
        expect(summary.totalMergedQuantity).toBe(3);
        expect(summary.totalOverflowQuantity).toBe(0);
    });
});

describe('mergeCartLines overlapping product', () => {
    it('sums quantities when below the limit', () => {
        const { items, conflicts, summary } = mergeCartLines({
            guestItems: [guest({ quantity: 2 })],
            customerItems: [customer({ quantity: 3 })],
        });

        expect(items).toHaveLength(1);
        expect(items[0].quantity).toBe(5);
        expect(items[0].overflowQuantity).toBe(0);
        expect(conflicts).toHaveLength(0);
        expect(summary.totalOverflowQuantity).toBe(0);
    });

    it('preserves overflow above the limit without discarding', () => {
        const { items, conflicts, summary } = mergeCartLines({
            guestItems: [guest({ quantity: 99 })],
            customerItems: [customer({ quantity: 2 })],
        });

        expect(items[0].quantity).toBe(99);
        expect(items[0].overflowQuantity).toBe(2);
        expect(items[0].requestedQuantity).toBe(101);
        expect(conflicts).toHaveLength(1);
        expect(conflicts[0].type).toBe('quantity-limit');
        expect(conflicts[0].requestedQuantity).toBe(101);
        expect(conflicts[0].allowedQuantity).toBe(99);
        expect(conflicts[0].overflowQuantity).toBe(2);
        expect(summary.totalOverflowQuantity).toBe(2);
        expect(summary.hasConflicts).toBe(true);
    });

    it('does not mutate the input arrays', () => {
        const g = [guest({ quantity: 5 })];
        const c = [customer({ quantity: 5 })];
        const beforeGuest = JSON.parse(JSON.stringify(g));
        const beforeCustomer = JSON.parse(JSON.stringify(c));

        mergeCartLines({ guestItems: g, customerItems: c });

        expect(g).toEqual(beforeGuest);
        expect(c).toEqual(beforeCustomer);
    });

    it('reports guest and customer quantities in conflicts', () => {
        const { conflicts } = mergeCartLines({
            guestItems: [guest({ quantity: 60 })],
            customerItems: [customer({ quantity: 50 })],
        });

        expect(conflicts[0].guestQuantity).toBe(60);
        expect(conflicts[0].customerQuantity).toBe(50);
        expect(conflicts[0].requestedQuantity).toBe(110);
    });
});

describe('mergeCartLines stock validation', () => {
    it('produces an insufficient-stock conflict when authoritative stock exists', () => {
        const { items, conflicts, summary } = mergeCartLines({
            guestItems: [guest({ quantity: 4 })],
            customerItems: [customer({ quantity: 4 })],
            stockByProductId: {
                'parts-wheels-forged-alloy-wheels-18': 7,
            },
        });

        expect(items[0].quantity).toBe(7);
        expect(items[0].overflowQuantity).toBe(1);
        expect(conflicts.some((c) => c.type === 'insufficient-stock')).toBe(true);
        expect(summary.hasConflicts).toBe(true);
    });

    it('skips stock validation when no authoritative inventory is supplied', () => {
        const { items, conflicts } = mergeCartLines({
            guestItems: [guest({ quantity: 50 })],
            customerItems: [customer({ quantity: 60 })],
        });

        expect(items[0].quantity).toBe(99);
        expect(items[0].overflowQuantity).toBe(11);
        expect(conflicts.some((c) => c.type === 'insufficient-stock')).toBe(false);
    });
});

describe('mergeCartLines unresolved items', () => {
    it('preserves unresolved legacy items as separate lines', () => {
        const { items } = mergeCartLines({
            guestItems: [
                {
                    id: 'wheel-1',
                    name: 'Wheel',
                    quantity: 2,
                    legacyPrice: '$1,200.50',
                    priceStatus: 'unsupported-currency',
                },
            ],
            customerItems: [],
        });

        expect(items).toHaveLength(1);
        expect(items[0].productId).toBeNull();
        expect(items[0].priceStatus).toBe('unsupported-currency');
        expect(items[0].legacyPrice).toBe('$1,200.50');
        expect(items[0].quantity).toBe(2);
    });
});

describe('mergeCartLines idempotency', () => {
    it('produces the same result for repeated identical merges', () => {
        const params = {
            guestItems: [guest({ quantity: 3 })],
            customerItems: [customer({ quantity: 4 })],
            maxQuantityPerItem: 99,
        };

        const first = mergeCartLines(params);
        const second = mergeCartLines(params);

        expect(first).toEqual(second);
    });
});
