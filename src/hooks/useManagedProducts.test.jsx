import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const mockGetManagedProducts = vi.fn();

vi.mock('../data/providers/catalog/managedProvider', () => ({
  getManagedProducts: (...args) => mockGetManagedProducts(...args),
}));

import { useManagedProducts } from './useManagedProducts';

const managed = (id) => ({
  id,
  name: `Product ${id}`,
  categoryId: 'exterior',
  childId: 'wheels',
  priceMinor: 100,
  currency: 'PKR',
});

describe('useManagedProducts', () => {
  beforeEach(() => {
    mockGetManagedProducts.mockReset();
  });

  it('starts loading and returns products', async () => {
    mockGetManagedProducts.mockResolvedValue({
      products: [managed('managed-1')],
      error: null,
    });
    const { result } = renderHook(() => useManagedProducts());
    expect(result.current.managedLoading).toBe(true);
    await waitFor(() => expect(result.current.managedLoading).toBe(false));
    expect(result.current.managedProducts).toHaveLength(1);
    expect(result.current.managedError).toBeNull();
  });

  it('drops managed products that collide with static IDs', async () => {
    mockGetManagedProducts.mockResolvedValue({
      products: [
        // This ID exists in the canonical static catalog.
        managed('parts-wheels-forged-alloy-wheels-18'),
        managed('managed-1'),
      ],
      error: null,
    });
    const { result } = renderHook(() => useManagedProducts());
    await waitFor(() => expect(result.current.managedLoading).toBe(false));
    expect(result.current.managedProducts.map(p => p.id)).toEqual(['managed-1']);
  });

  it('exposes Firestore read errors without hiding static catalog', async () => {
    mockGetManagedProducts.mockResolvedValue({
      products: [],
      error: new Error('offline'),
    });
    const { result } = renderHook(() => useManagedProducts());
    await waitFor(() => expect(result.current.managedLoading).toBe(false));
    expect(result.current.managedProducts).toEqual([]);
    expect(result.current.managedError).toBeTruthy();
  });

  it('handles a rejected provider call', async () => {
    mockGetManagedProducts.mockRejectedValue(new Error('unexpected'));
    const { result } = renderHook(() => useManagedProducts());
    await waitFor(() => expect(result.current.managedLoading).toBe(false));
    expect(result.current.managedProducts).toEqual([]);
    expect(result.current.managedError).toBeTruthy();
  });
});
