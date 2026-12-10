import { describe, it, expect } from 'vitest';
import { filterAdminProducts, paginate, ADMIN_PAGE_SIZE } from './adminCatalogFilters';

const products = [
  { id: 'p-1', name: 'Forged Alloy Wheels', categoryId: 'exterior', childId: 'wheels' },
  { id: 'p-2', name: 'Chrome Racing Rims', categoryId: 'exterior', childId: 'wheels' },
  { id: 'p-3', name: 'Racing Seats', categoryId: 'interior', childId: 'seats' },
  { id: 'p-4', name: 'Car Audio System', categoryId: 'tech', childId: 'audio' },
];

describe('filterAdminProducts', () => {
  it('returns all products for empty query', () => {
    expect(filterAdminProducts(products, '')).toHaveLength(4);
    expect(filterAdminProducts(products, '   ')).toHaveLength(4);
  });

  it('searches by product ID', () => {
    expect(filterAdminProducts(products, 'p-2')).toEqual([products[1]]);
  });

  it('searches by name', () => {
    expect(filterAdminProducts(products, 'racing')).toHaveLength(2);
  });

  it('searches by category', () => {
    expect(filterAdminProducts(products, 'interior')).toEqual([products[2]]);
  });

  it('searches by child category', () => {
    expect(filterAdminProducts(products, 'audio')).toEqual([products[3]]);
  });

  it('is case-insensitive and trims whitespace', () => {
    expect(filterAdminProducts(products, '  CHROME  ')).toEqual([products[1]]);
  });

  it('returns empty for no matches', () => {
    expect(filterAdminProducts(products, 'nonexistent')).toEqual([]);
  });

  it('handles invalid input', () => {
    expect(filterAdminProducts(null, 'x')).toEqual([]);
    expect(filterAdminProducts(products, null)).toHaveLength(4);
  });
});

describe('paginate', () => {
  const many = Array.from({ length: 25 }, (_, i) => ({ id: `item-${i}` }));

  it('returns the first page by default', () => {
    const result = paginate(many, 1);
    expect(result.items).toHaveLength(ADMIN_PAGE_SIZE);
    expect(result.totalItems).toBe(25);
    expect(result.totalPages).toBe(3);
    expect(result.page).toBe(1);
  });

  it('returns the last partial page', () => {
    const result = paginate(many, 3);
    expect(result.items).toHaveLength(5);
    expect(result.items[0].id).toBe('item-20');
  });

  it('clamps out-of-range pages', () => {
    expect(paginate(many, 99).page).toBe(3);
    expect(paginate(many, 0).page).toBe(1);
    expect(paginate(many, -5).page).toBe(1);
  });

  it('handles empty lists', () => {
    const result = paginate([], 1);
    expect(result.items).toEqual([]);
    expect(result.totalPages).toBe(1);
    expect(result.page).toBe(1);
  });

  it('supports a custom page size', () => {
    const result = paginate(many, 2, 5);
    expect(result.items[0].id).toBe('item-5');
    expect(result.totalPages).toBe(5);
  });

  it('does not duplicate or lose items across pages', () => {
    const seen = new Set();
    for (let page = 1; page <= 3; page += 1) {
      for (const item of paginate(many, page).items) {
        expect(seen.has(item.id)).toBe(false);
        seen.add(item.id);
      }
    }
    expect(seen.size).toBe(25);
  });
});
