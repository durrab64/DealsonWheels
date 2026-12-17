import { describe, it, expect } from 'vitest';
import { searchProducts } from '../data/productSearch';

describe('Product search', () => {
  it('returns empty array for empty query', () => {
    expect(searchProducts('')).toEqual([]);
    expect(searchProducts('   ')).toEqual([]);
    expect(searchProducts(null)).toEqual([]);
    expect(searchProducts(undefined)).toEqual([]);
  });

  it('searches by product name (case-insensitive)', () => {
    const results = searchProducts('forged alloy');
    expect(results.length).toBeGreaterThan(0);
    expect(results.some(r => r.name.toLowerCase().includes('forged alloy'))).toBe(true);
  });

  it('searches by description', () => {
    const results = searchProducts('lightweight');
    expect(results.length).toBeGreaterThan(0);
  });

  it('searches by category', () => {
    const results = searchProducts('exterior');
    expect(results.length).toBeGreaterThan(0);
    expect(results.every(r => r.categoryType === 'exterior')).toBe(true);
  });

  it('searches by child category', () => {
    const results = searchProducts('wheels');
    expect(results.length).toBeGreaterThan(0);
  });

  it('handles partial queries', () => {
    const results = searchProducts('forg');
    expect(results.length).toBeGreaterThan(0);
  });

  it('trims whitespace', () => {
    const results1 = searchProducts('  forged  ');
    const results2 = searchProducts('forged');
    expect(results1.length).toBe(results2.length);
  });

  it('returns stable product IDs', () => {
    const results = searchProducts('wheels');
    expect(results.every(r => typeof r.id === 'string' && r.id.length > 0)).toBe(true);
  });

  it('returns integer paisa prices', () => {
    const results = searchProducts('wheels');
    expect(results.every(r => Number.isInteger(r.price))).toBe(true);
  });

  it('returns every match by default (no artificial 20 cap)', () => {
    const all = searchProducts('a'); // broad query
    expect(all.length).toBeGreaterThan(20);
    // Explicit limits still work for compact surfaces (navbar dropdown).
    expect(searchProducts('a', { limit: 20 })).toHaveLength(20);
    expect(searchProducts('a', 20)).toHaveLength(20);
  });

  it('respects custom limit', () => {
    const results = searchProducts('a', 5);
    expect(results.length).toBeLessThanOrEqual(5);
  });

  it('returns no results for non-matching query', () => {
    const results = searchProducts('xyznonexistent123');
    expect(results.length).toBe(0);
  });

  it('handles missing optional fields gracefully', () => {
    // Should not crash
    const results = searchProducts('test');
    expect(Array.isArray(results)).toBe(true);
  });

  it('includes product navigation info', () => {
    const results = searchProducts('forged alloy');
    expect(results.length).toBeGreaterThan(0);
    const result = results[0];
    expect(result.isProduct).toBe(true);
    expect(result.categoryType).toBeTruthy();
    expect(result.childId).toBeTruthy();
    expect(result.id).toBeTruthy();
  });

  it('returns empty array for null/undefined', () => {
    expect(searchProducts(null)).toEqual([]);
    expect(searchProducts(undefined)).toEqual([]);
  });

  describe('managed (Firestore) products', () => {
    const managedFixture = [
      {
        id: 'managed-wheel-1',
        name: 'Managed Carbon Wheel',
        description: 'Firestore-managed wheel',
        categoryId: 'exterior',
        childId: 'wheels',
        priceMinor: 12345,
        currency: 'PKR',
      },
    ];

    it('matches managed products by name', () => {
      const results = searchProducts('carbon wheel', { managedProducts: managedFixture });
      expect(results.some(r => r.id === 'managed-wheel-1' && r.managed)).toBe(true);
    });

    it('matches managed products by category', () => {
      // High limit so static matches cannot crowd out the managed result.
      const results = searchProducts('exterior', { limit: 500, managedProducts: managedFixture });
      expect(results.some(r => r.id === 'managed-wheel-1')).toBe(true);
    });

    it('does not match unrelated managed products', () => {
      const results = searchProducts('xyznonexistent', { managedProducts: managedFixture });
      expect(results).toEqual([]);
    });

    it('never duplicates IDs when managed collides with static', () => {
      const colliding = [
        {
          id: 'parts-wheels-forged-alloy-wheels-18',
          name: 'Forged Alloy Wheels 18"',
          description: 'duplicate',
          categoryId: 'exterior',
          childId: 'wheels',
          priceMinor: 1,
          currency: 'PKR',
        },
      ];
      const results = searchProducts('forged', { managedProducts: colliding });
      const ids = results.map(r => r.id);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it('preserves stable IDs and navigation info for managed results', () => {
      const results = searchProducts('carbon wheel', { managedProducts: managedFixture });
      const managed = results.find(r => r.id === 'managed-wheel-1');
      expect(managed.categoryType).toBe('exterior');
      expect(managed.childId).toBe('wheels');
      expect(managed.isProduct).toBe(true);
      expect(Number.isInteger(managed.price)).toBe(true);
    });

    it('applies the result limit across both sources', () => {
      const results = searchProducts('a', { limit: 5, managedProducts: managedFixture });
      expect(results.length).toBeLessThanOrEqual(5);
    });

    it('works with an empty managed list', () => {
      const results = searchProducts('forged', { managedProducts: [] });
      expect(results.length).toBeGreaterThan(0);
    });
  });
});
