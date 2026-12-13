import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  onSnapshot: vi.fn(),
  authCallback: null,
  currentUser: { uid: 'user-a' },
}));

vi.mock('../firebase/firestore.js', () => ({
  getFirestoreDb: vi.fn(async () => ({})),
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => 'orders-collection'),
  query: vi.fn((...args) => ({ args })),
  where: vi.fn(() => 'where'),
  orderBy: vi.fn(() => 'orderby'),
  onSnapshot: (...args) => mocks.onSnapshot(...args),
}));

vi.mock('../data/compose.js', () => ({
  authProvider: {
    getCurrentUser: () => mocks.currentUser,
    onAuthStateChanged: (cb) => {
      mocks.authCallback = cb;
      return () => { mocks.authCallback = null; };
    },
  },
}));

import { useCustomerOrders } from './useCustomerOrders';

const doc = (id, orderId) => ({ id, data: () => ({ orderId }) });

/** Subscription mock that records each call's next/error callbacks. */
const installSubscriptionMock = () => {
  const calls = [];
  mocks.onSnapshot.mockImplementation((_q, next, errorCb) => {
    const entry = { next, errorCb, unsubscribe: vi.fn() };
    calls.push(entry);
    return entry.unsubscribe;
  });
  return calls;
};

const switchUser = async (user) => {
  mocks.currentUser = user;
  await act(async () => {
    mocks.authCallback?.(user);
  });
};

describe('useCustomerOrders', () => {
  beforeEach(() => {
    mocks.onSnapshot.mockReset();
    mocks.currentUser = { uid: 'user-a' };
  });

  it('subscribes to the signed-in customer orders and cleans up on unmount', async () => {
    const calls = installSubscriptionMock();
    const { result, unmount } = renderHook(() => useCustomerOrders());

    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => {
      calls[0].next({ docs: [doc('o1', 'ORD-A1')] });
    });

    expect(result.current.orders).toHaveLength(1);
    expect(result.current.loading).toBe(false);

    unmount();
    expect(calls[0].unsubscribe).toHaveBeenCalled();
  });

  it('exposes listener errors', async () => {
    const calls = installSubscriptionMock();
    const { result } = renderHook(() => useCustomerOrders());

    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => {
      calls[0].errorCb(new Error('permission-denied'));
    });

    expect(result.current.error).toBeTruthy();
    expect(result.current.loading).toBe(false);
  });

  it('hides the previous account immediately after a UID switch (M1)', async () => {
    const calls = installSubscriptionMock();
    const { result } = renderHook(() => useCustomerOrders());

    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => {
      calls[0].next({ docs: [doc('a1', 'ORD-A1')] });
    });
    expect(result.current.orders.map((o) => o.id)).toEqual(['a1']);

    // Switch to B: no render may expose A's orders before B's snapshot.
    await switchUser({ uid: 'user-b' });
    expect(result.current.orders).toEqual([]);
    expect(result.current.loading).toBe(true);

    // A's subscription was unsubscribed...
    expect(calls[0].unsubscribe).toHaveBeenCalled();
    // ...and B's subscription delivers B's orders.
    await waitFor(() => expect(calls).toHaveLength(2));
    await act(async () => {
      calls[1].next({ docs: [doc('b1', 'ORD-B1')] });
    });
    expect(result.current.orders.map((o) => o.id)).toEqual(['b1']);
  });

  it('ignores a late callback from the previous account', async () => {
    const calls = installSubscriptionMock();
    const { result } = renderHook(() => useCustomerOrders());

    await waitFor(() => expect(calls).toHaveLength(1));
    await switchUser({ uid: 'user-b' });
    await waitFor(() => expect(calls).toHaveLength(2));

    // A's old callback fires late with A's data.
    await act(async () => {
      calls[0].next({ docs: [doc('a-late', 'ORD-A-LATE')] });
    });

    expect(result.current.orders.map((o) => o.id)).not.toContain('a-late');
    expect(result.current.uid).toBe('user-b');
  });

  it('clears orders immediately on logout', async () => {
    const calls = installSubscriptionMock();
    const { result } = renderHook(() => useCustomerOrders());

    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => {
      calls[0].next({ docs: [doc('a1', 'ORD-A1')] });
    });
    expect(result.current.orders).toHaveLength(1);

    await switchUser(null);

    expect(result.current.orders).toEqual([]);
    expect(result.current.loading).toBe(false);
    expect(calls[0].unsubscribe).toHaveBeenCalled();
  });
});
