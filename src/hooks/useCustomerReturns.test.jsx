import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({ getDocs: vi.fn(), getDoc: vi.fn() }));

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  collection: vi.fn((_db, ...segments) => ({ path: segments.join('/') })),
  query: vi.fn((ref) => ref),
  where: vi.fn(() => 'where'),
  getDocs: (...args) => mocks.getDocs(...args),
  doc: vi.fn((_db, ...segments) => ({ path: segments.join('/') })),
  getDoc: (...args) => mocks.getDoc(...args),
}));

vi.mock('../firebase/config.js', () => ({ app: {} }));

import { useCustomerReturns } from './useCustomerReturns';

const caseDoc = { id: 'c1', data: () => ({ orderId: 'o1', customerUid: 'user-a', status: 'resolved' }) };
const caseHistoryDoc = { id: 'h1', data: () => ({ action: 'approved', toStatus: 'approved', at: { toMillis: () => 1 } }) };
const refundHistoryDoc = { id: 'r1', data: () => ({ action: 'paid', toStatus: 'paid', at: { toMillis: () => 2 } }) };

const installHappyPath = () => {
  mocks.getDocs.mockImplementation(async (ref) => {
    if (ref.path === 'returnRequests') return { docs: [caseDoc] };
    if (ref.path === 'returnRequests/c1/history') return { docs: [caseHistoryDoc] };
    if (ref.path === 'returnRequests/c1/refunds/c1/history') return { docs: [refundHistoryDoc] };
    return { docs: [] };
  });
  mocks.getDoc.mockResolvedValue({
    exists: () => true,
    data: () => ({ status: 'paid', approvedAmountMinor: 100 }),
  });
};

describe('useCustomerReturns', () => {
  beforeEach(() => {
    mocks.getDocs.mockReset();
    mocks.getDoc.mockReset();
  });

  it('loads cases with their refund and both histories', async () => {
    installHappyPath();
    const { result } = renderHook(() => useCustomerReturns('user-a'));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.cases.map((c) => c.id)).toEqual(['c1']);
    expect(result.current.refundsByCase.c1.status).toBe('paid');
    expect(result.current.caseHistoryByCase.c1.map((e) => e.id)).toEqual(['h1']);
    expect(result.current.refundHistoryByCase.c1.map((e) => e.id)).toEqual(['r1']);
    expect(result.current.historyErrors).toEqual({});
  });

  it('keeps cases when a history read fails, and reports it', async () => {
    mocks.getDocs.mockImplementation(async (ref) => {
      if (ref.path === 'returnRequests') return { docs: [caseDoc] };
      if (ref.path === 'returnRequests/c1/history') throw new Error('permission-denied');
      return { docs: [] };
    });
    mocks.getDoc.mockResolvedValue({ exists: () => false });

    const { result } = renderHook(() => useCustomerReturns('user-a'));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.cases).toHaveLength(1);
    expect(result.current.caseHistoryByCase.c1).toBeUndefined();
    expect(result.current.historyErrors.c1).toContain('permission-denied');
  });

  it('never exposes a previous account after a UID switch', async () => {
    installHappyPath();
    const { result, rerender } = renderHook(({ uid }) => useCustomerReturns(uid), {
      initialProps: { uid: 'user-a' },
    });
    await waitFor(() => expect(result.current.cases).toHaveLength(1));

    rerender({ uid: 'user-b' });
    expect(result.current.cases).toEqual([]);
    expect(result.current.caseHistoryByCase).toEqual({});
    expect(result.current.loading).toBe(true);
  });

  it('exposes nothing after logout', async () => {
    installHappyPath();
    const { result, rerender } = renderHook(({ uid }) => useCustomerReturns(uid), {
      initialProps: { uid: 'user-a' },
    });
    await waitFor(() => expect(result.current.cases).toHaveLength(1));

    rerender({ uid: null });
    expect(result.current.cases).toEqual([]);
    expect(result.current.loading).toBe(false);
  });
});
