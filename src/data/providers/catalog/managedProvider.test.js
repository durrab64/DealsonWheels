import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockGetDocs = vi.fn();

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((db, col) => ({ col })),
  query: vi.fn((ref, ...rest) => ({ ref, rest })),
  limit: vi.fn((n) => ({ n })),
  getDocs: (...args) => mockGetDocs(...args),
  doc: vi.fn((db, col, id) => ({ col, id })),
  getDoc: vi.fn(async (ref) => ({
    exists: () => ref.id === 'managed-1',
    id: ref.id,
    data: () => ({
      name: 'Managed Wheel',
      description: 'A managed product',
      categoryId: 'exterior',
      childId: 'wheels',
      priceMinor: 19999,
      currency: 'PKR',
    }),
  })),
}));

vi.mock('../../../firebase/firestore.js', () => ({
  getFirestoreDb: vi.fn(async () => ({})),
}));

vi.mock('../../money.js', () => ({
  createMoney: (n, c = 'PKR') => ({ currency: c, amountMinor: n }),
}));

import {
  normalizeManagedProduct,
  getManagedProducts,
  getManagedProductById,
  toCustomerSummary,
  invalidateManagedProductsCache,
} from './managedProvider';

const validDoc = {
  name: 'Managed Wheel',
  description: 'A managed product',
  categoryId: 'exterior',
  childId: 'wheels',
  priceMinor: 19999,
  currency: 'PKR',
  image: '/images/wheels/test.png',
};

describe('normalizeManagedProduct', () => {
  it('normalizes a valid document', () => {
    const p = normalizeManagedProduct('managed-1', validDoc);
    expect(p).toMatchObject({
      id: 'managed-1',
      name: 'Managed Wheel',
      categoryId: 'exterior',
      childId: 'wheels',
      priceMinor: 19999,
      currency: 'PKR',
      managed: true,
    });
  });

  it('returns null for missing ID', () => {
    expect(normalizeManagedProduct('', validDoc)).toBeNull();
    expect(normalizeManagedProduct(null, validDoc)).toBeNull();
  });

  it('returns null for missing name', () => {
    expect(normalizeManagedProduct('id', { ...validDoc, name: '  ' })).toBeNull();
  });

  it('returns null for missing category', () => {
    expect(normalizeManagedProduct('id', { ...validDoc, categoryId: '' })).toBeNull();
    expect(normalizeManagedProduct('id', { ...validDoc, childId: '' })).toBeNull();
  });

  it('returns null for invalid price (float, negative, missing)', () => {
    expect(normalizeManagedProduct('id', { ...validDoc, priceMinor: 10.5 })).toBeNull();
    expect(normalizeManagedProduct('id', { ...validDoc, priceMinor: -1 })).toBeNull();
    expect(normalizeManagedProduct('id', { ...validDoc, priceMinor: undefined })).toBeNull();
  });

  it('returns null for non-PKR currency', () => {
    expect(normalizeManagedProduct('id', { ...validDoc, currency: 'USD' })).toBeNull();
  });

  it('handles missing optional fields safely', () => {
    const p = normalizeManagedProduct('id', {
      ...validDoc,
      description: undefined,
      image: undefined,
      originalPriceMinor: undefined,
    });
    expect(p.description).toBe('');
    expect(p.image).toBe('');
    expect(p.originalPriceMinor).toBe(19999);
    expect(p.discountPercent).toBe(0);
    expect(p.rating).toBeNull();
  });
});

describe('toCustomerSummary', () => {
  it('produces a cart-compatible summary with Money price', () => {
    const p = normalizeManagedProduct('managed-1', validDoc);
    const summary = toCustomerSummary(p, { icon: 'Wheel' });
    expect(summary.id).toBe('managed-1');
    expect(summary.price).toEqual({ currency: 'PKR', amountMinor: 19999 });
    expect(summary.originalPrice).toEqual({ currency: 'PKR', amountMinor: 19999 });
    expect(summary.rating).toBeNull();
    expect(summary.icon).toBe('Wheel');
  });
});

describe('getManagedProducts', () => {
  beforeEach(() => {
    mockGetDocs.mockReset();
    invalidateManagedProductsCache();
    // Bypass the unit-test network guard: getFirestoreDb is mocked, so no
    // real connection is made.
    import.meta.env.VITE_FIRESTORE_EMULATOR_HOST = '127.0.0.1';
  });

  it('returns normalized products', async () => {
    mockGetDocs.mockResolvedValue({
      docs: [
        { id: 'managed-1', data: () => validDoc },
        { id: 'invalid', data: () => ({ name: '' }) },
      ],
    });
    const { products, error } = await getManagedProducts();
    expect(error).toBeNull();
    expect(products).toHaveLength(1);
    expect(products[0].id).toBe('managed-1');
  });

  it('returns empty list with error on Firestore failure', async () => {
    mockGetDocs.mockRejectedValue(new Error('network'));
    const { products, error } = await getManagedProducts();
    expect(products).toEqual([]);
    expect(error).toBeTruthy();
  });

  it('caches successful reads until invalidated', async () => {
    mockGetDocs.mockResolvedValue({ docs: [] });
    await getManagedProducts();
    await getManagedProducts();
    expect(mockGetDocs).toHaveBeenCalledTimes(1);
    invalidateManagedProductsCache();
    await getManagedProducts();
    expect(mockGetDocs).toHaveBeenCalledTimes(2);
  });

  it('does not cache failures', async () => {
    mockGetDocs.mockRejectedValueOnce(new Error('network'));
    await getManagedProducts();
    mockGetDocs.mockResolvedValue({ docs: [] });
    const { error } = await getManagedProducts();
    expect(error).toBeNull();
  });

  it('deduplicates concurrent reads into a single request', async () => {
    mockGetDocs.mockResolvedValue({ docs: [] });
    await Promise.all([getManagedProducts(), getManagedProducts(), getManagedProducts()]);
    expect(mockGetDocs).toHaveBeenCalledTimes(1);
  });
});

describe('getManagedProductById', () => {
  it('returns null for invalid IDs', async () => {
    expect(await getManagedProductById('')).toBeNull();
    expect(await getManagedProductById(null)).toBeNull();
  });

  it('returns normalized product when the document exists', async () => {
    const p = await getManagedProductById('managed-1');
    expect(p.id).toBe('managed-1');
  });

  it('returns null when the document is missing', async () => {
    expect(await getManagedProductById('missing')).toBeNull();
  });
});
