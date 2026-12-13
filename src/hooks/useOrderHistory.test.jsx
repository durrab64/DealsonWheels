import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  getDocs: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  startAfter: vi.fn(),
  collection: vi.fn(),
}));

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  collection: (...a) => mocks.collection(...a),
  query: (...a) => mocks.query(...a),
  where: (...a) => mocks.where(...a),
  orderBy: (...a) => mocks.orderBy(...a),
  limit: (...a) => mocks.limit(...a),
  startAfter: (...a) => mocks.startAfter(...a),
  getDocs: (...a) => mocks.getDocs(...a),
}));

vi.mock('../firebase/config.js', () => ({ app: {} }));

import { useOrderHistory, ORDER_HISTORY_PAGE_SIZE } from './useOrderHistory';

const doc = (id) => ({ id, data: () => ({ orderId: `ORD-${id}` }) });
const docs = (count, offset = 0) =>
  Array.from({ length: count }, (_, i) => doc(`o${offset + i + 1}`));

/** Constraints of the Nth query call, excluding the collection reference. */
const constraintsOf = (n) => mocks.query.mock.calls[n].slice(1);

// Proves the first page carries no cursor.
const firstPageHasCursor = () => constraintsOf(0).some((c) => c && c.startAfter);

describe('useOrderHistory', () => {
  beforeEach(() => {
    for (const fn of Object.values(mocks)) fn.mockReset();
    mocks.collection.mockReturnValue('orders');
    mocks.where.mockImplementation((field, op, value) => ({ where: [field, op, value] }));
    mocks.orderBy.mockImplementation((field, dir) => ({ orderBy: [field, dir] }));
    mocks.limit.mockImplementation((n) => ({ limit: n }));
    mocks.startAfter.mockImplementation((cursor) => ({ startAfter: cursor }));
    mocks.query.mockImplementation((...args) => ({ args }));
  });

  it('loads at most one page and requests page size + 1', async () => {
    mocks.getDocs.mockResolvedValue({ docs: docs(ORDER_HISTORY_PAGE_SIZE + 1) });
    const { result } = renderHook(() => useOrderHistory('user-a'));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.orders).toHaveLength(ORDER_HISTORY_PAGE_SIZE);
    expect(result.current.hasMore).toBe(true);
    expect(mocks.limit).toHaveBeenCalledWith(ORDER_HISTORY_PAGE_SIZE + 1);
    expect(firstPageHasCursor()).toBe(false);
  });

  it('scopes the query to the verified UID and sorts newest first', async () => {
    mocks.getDocs.mockResolvedValue({ docs: [] });
    renderHook(() => useOrderHistory('user-a'));
    await waitFor(() => expect(mocks.getDocs).toHaveBeenCalled());

    expect(mocks.where).toHaveBeenCalledWith('customerUid', '==', 'user-a');
    expect(mocks.orderBy).toHaveBeenCalledWith('createdAt', 'desc');
  });

  it('uses the last document as the cursor for the next page', async () => {
    const firstPage = docs(ORDER_HISTORY_PAGE_SIZE + 1);
    mocks.getDocs
      .mockResolvedValueOnce({ docs: firstPage })
      .mockResolvedValueOnce({ docs: docs(3, ORDER_HISTORY_PAGE_SIZE) });
    const { result } = renderHook(() => useOrderHistory('user-a'));
    await waitFor(() => expect(result.current.loading).toBe(false));

    const secondPageCursor = firstPage[ORDER_HISTORY_PAGE_SIZE - 1];

    await act(async () => {
      result.current.next();
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(mocks.startAfter).toHaveBeenCalledWith(secondPageCursor);
    expect(result.current.page).toBe(1);
    expect(result.current.hasMore).toBe(false);
    expect(result.current.orders).toHaveLength(3);
  });

  it('returns to the previous page from cache without refetching', async () => {
    mocks.getDocs
      .mockResolvedValueOnce({ docs: docs(ORDER_HISTORY_PAGE_SIZE + 1) })
      .mockResolvedValueOnce({ docs: docs(3, ORDER_HISTORY_PAGE_SIZE) });
    const { result } = renderHook(() => useOrderHistory('user-a'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const firstPageIds = result.current.orders.map((o) => o.id);

    await act(async () => { result.current.next(); });
    await waitFor(() => expect(result.current.page).toBe(1));

    await act(async () => { result.current.previous(); });
    await waitFor(() => expect(result.current.page).toBe(0));

    expect(result.current.orders.map((o) => o.id)).toEqual(firstPageIds);
    expect(mocks.getDocs).toHaveBeenCalledTimes(2); // cache, no third read
  });

  it('does not duplicate orders across page boundaries', async () => {
    mocks.getDocs
      .mockResolvedValueOnce({ docs: docs(ORDER_HISTORY_PAGE_SIZE + 1) })
      .mockResolvedValueOnce({ docs: docs(5, ORDER_HISTORY_PAGE_SIZE) });
    const { result } = renderHook(() => useOrderHistory('user-a'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const firstIds = result.current.orders.map((o) => o.id);

    await act(async () => { result.current.next(); });
    await waitFor(() => expect(result.current.page).toBe(1));

    const secondIds = result.current.orders.map((o) => o.id);
    expect(secondIds.filter((id) => firstIds.includes(id))).toEqual([]);
  });

  it('handles an empty history', async () => {
    mocks.getDocs.mockResolvedValue({ docs: [] });
    const { result } = renderHook(() => useOrderHistory('user-a'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.orders).toEqual([]);
    expect(result.current.hasMore).toBe(false);
    expect(result.current.page).toBe(0);
  });

  it('exposes errors', async () => {
    mocks.getDocs.mockRejectedValue(new Error('permission-denied'));
    const { result } = renderHook(() => useOrderHistory('user-a'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeTruthy();
    expect(result.current.orders).toEqual([]);
  });

  it('disables navigation at the boundaries', async () => {
    mocks.getDocs.mockResolvedValue({ docs: docs(2) });
    const { result } = renderHook(() => useOrderHistory('user-a'));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => { result.current.previous(); });
    expect(result.current.page).toBe(0);

    await act(async () => { result.current.next(); }); // hasMore false
    expect(result.current.page).toBe(0);
    expect(mocks.getDocs).toHaveBeenCalledTimes(1);
  });

  it('never exposes the previous account after a UID switch', async () => {
    mocks.getDocs
      .mockResolvedValueOnce({ docs: [doc('a1')] })
      .mockResolvedValueOnce({ docs: [doc('b1')] });
    const { result, rerender } = renderHook(({ uid }) => useOrderHistory(uid), {
      initialProps: { uid: 'user-a' },
    });
    await waitFor(() => expect(result.current.orders.map((o) => o.id)).toEqual(['a1']));

    rerender({ uid: 'user-b' });
    // Render-time guard: A's orders are hidden immediately.
    expect(result.current.orders).toEqual([]);
    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.orders.map((o) => o.id)).toEqual(['b1']));
  });

  it('drops a pending response after logout', async () => {
    let resolveFirst;
    mocks.getDocs.mockReturnValueOnce(new Promise((resolve) => { resolveFirst = resolve; }));
    const { result, rerender } = renderHook(({ uid }) => useOrderHistory(uid), {
      initialProps: { uid: 'user-a' },
    });
    await waitFor(() => expect(result.current.loading).toBe(true));

    rerender({ uid: null });
    expect(result.current.orders).toEqual([]);
    expect(result.current.loading).toBe(false);

    await act(async () => {
      resolveFirst({ docs: [doc('late')] });
    });

    expect(result.current.orders).toEqual([]);
  });
});
