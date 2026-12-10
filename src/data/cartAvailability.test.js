import { describe, it, expect } from 'vitest';
import { isCartItemUnavailable, partitionCartItems } from './cartAvailability';
import { productsById } from './catalog/products.js';

const staticId = Object.keys(productsById)[0];

describe('cartAvailability', () => {
  it('treats static catalog items as available', () => {
    expect(isCartItemUnavailable({ id: staticId, productId: staticId, source: 'catalog' })).toBe(false);
  });

  it('treats explicitly managed items as unavailable', () => {
    expect(isCartItemUnavailable({ id: 'managed-1', productId: 'managed-1', managed: true })).toBe(true);
  });

  it('treats resolved IDs unknown to the static catalog as unavailable', () => {
    expect(isCartItemUnavailable({ id: 'gone-1', productId: 'gone-1', source: 'catalog' })).toBe(true);
  });

  it('does not classify legacy entries as managed-unavailable', () => {
    expect(isCartItemUnavailable({ id: '__legacy__x', productId: null, source: 'legacy' })).toBe(false);
  });

  it('handles invalid input safely', () => {
    expect(isCartItemUnavailable(null)).toBe(false);
    expect(isCartItemUnavailable(undefined)).toBe(false);
  });

  it('partitions without dropping entries', () => {
    const items = [
      { id: staticId, productId: staticId, source: 'catalog' },
      { id: 'managed-1', productId: 'managed-1', managed: true },
      { id: '__legacy__x', productId: null, source: 'legacy' },
    ];
    const { available, unavailable } = partitionCartItems(items);
    expect(available).toHaveLength(2);
    expect(unavailable).toHaveLength(1);
    expect(unavailable[0].id).toBe('managed-1');
    expect(available.length + unavailable.length).toBe(items.length);
  });

  it('handles non-array input', () => {
    expect(partitionCartItems(null)).toEqual({ available: [], unavailable: [] });
  });
});
