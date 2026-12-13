import React from 'react';
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

const mockUser = { uid: 'admin-1', email: 'admin@example.com', admin: true };
const mockOpenLogin = vi.fn();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser, openLogin: mockOpenLogin }),
}));

const mockGetDocs = vi.fn();
const mockQuery = vi.fn();
const mockCollection = vi.fn();
const mockWhere = vi.fn();
const mockOrderBy = vi.fn();
const mockLimit = vi.fn();
const mockStartAfter = vi.fn();
const mockHttpsCallable = vi.fn();

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  collection: (...args) => mockCollection(...args),
  query: (...args) => mockQuery(...args),
  where: (...args) => mockWhere(...args),
  orderBy: (...args) => mockOrderBy(...args),
  limit: (...args) => mockLimit(...args),
  startAfter: (...args) => mockStartAfter(...args),
  getDocs: (...args) => mockGetDocs(...args),
}));

vi.mock('firebase/functions', () => ({
  getFunctions: vi.fn(() => ({})),
  httpsCallable: (...args) => mockHttpsCallable(...args),
}));

vi.mock('../firebase/config.js', () => ({
  app: {},
}));

vi.mock('../data/money', () => ({
  formatMoney: (m) => `Rs ${m.amountMinor}`,
  createMoney: (n) => ({ currency: 'PKR', amountMinor: n }),
}));

import AdminOrdersPage from './AdminOrdersPage';

const renderPage = () =>
  render(
    <MemoryRouter>
      <AdminOrdersPage />
    </MemoryRouter>
  );

const makeDoc = (n) => ({
  id: `order-${n}`,
  data: () => ({
    orderId: `ORD-${String(n).padStart(3, '0')}`,
    status: 'pending',
    paymentStatus: 'unpaid',
    totalMinor: 1000 + n,
    createdAt: { toDate: () => new Date('2026-01-01') },
    customerUid: 'user-1',
  }),
});

const docs = (count, offset = 0) =>
  Array.from({ length: count }, (_, i) => makeDoc(offset + i + 1));

describe('AdminOrdersPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCollection.mockReturnValue('orders-collection');
    mockWhere.mockReturnValue('where-clause');
    mockOrderBy.mockReturnValue('orderby-clause');
    mockLimit.mockImplementation((n) => ({ limit: n }));
    mockStartAfter.mockImplementation((cursor) => ({ startAfter: cursor }));
    mockQuery.mockReturnValue('query');
  });

  afterEach(() => cleanup());

  it('shows loading state initially', () => {
    mockGetDocs.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByText(/Loading/i)).toBeTruthy();
  });

  it('renders order list when orders exist', async () => {
    mockGetDocs.mockResolvedValue({ docs: docs(1) });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('ORD-001')).toBeTruthy();
    });
  });

  it('shows empty state when no orders', async () => {
    mockGetDocs.mockResolvedValue({ docs: [] });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/No orders/i)).toBeTruthy();
    });
  });

  it('shows error state on fetch failure', async () => {
    mockGetDocs.mockRejectedValue(new Error('Network error'));
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/Network error/i)).toBeTruthy();
    });
  });

  it('limits the query and shows only one page of results', async () => {
    // 21 docs = full page (20) + 1 extra to signal more pages.
    mockGetDocs.mockResolvedValue({ docs: docs(21) });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('ORD-001')).toBeTruthy();
    });
    expect(mockLimit).toHaveBeenCalledWith(21); // PAGE_SIZE + 1
    expect(screen.queryByText('ORD-021')).toBeNull();
    expect(screen.getByText('ORD-020')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next' }).disabled).toBe(false);
    expect(screen.getByRole('button', { name: 'Previous' }).disabled).toBe(true);
  });

  it('loads the next page with a startAfter cursor', async () => {
    mockGetDocs
      .mockResolvedValueOnce({ docs: docs(21) })
      .mockResolvedValueOnce({ docs: docs(5, 20) });
    renderPage();
    await waitFor(() => expect(screen.getByText('ORD-001')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    await waitFor(() => {
      expect(screen.getByText('ORD-021')).toBeTruthy();
    });
    expect(mockStartAfter).toHaveBeenCalledTimes(1);
    // Cursor is the last document of the first page.
    expect(mockStartAfter.mock.calls[0][0].id).toBe('order-20');
    expect(screen.getByText('Page 2')).toBeTruthy();
    // Second page is short: no more pages.
    expect(screen.getByRole('button', { name: 'Next' }).disabled).toBe(true);
  });

  it('returns to the first page without a cursor', async () => {
    mockGetDocs
      .mockResolvedValueOnce({ docs: docs(21) })
      .mockResolvedValueOnce({ docs: docs(5, 20) })
      .mockResolvedValueOnce({ docs: docs(21) });
    renderPage();
    await waitFor(() => expect(screen.getByText('ORD-001')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(screen.getByText('Page 2')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    await waitFor(() => expect(screen.getByText('Page 1')).toBeTruthy());

    // startAfter was only used for the second page.
    expect(mockStartAfter).toHaveBeenCalledTimes(1);
    expect(mockGetDocs).toHaveBeenCalledTimes(3);
  });

  it('resets pagination and applies the filter when the status changes', async () => {
    mockGetDocs
      .mockResolvedValueOnce({ docs: docs(21) })
      .mockResolvedValueOnce({ docs: docs(5, 20) })
      .mockResolvedValueOnce({ docs: docs(2) });
    renderPage();
    await waitFor(() => expect(screen.getByText('ORD-001')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(screen.getByText('Page 2')).toBeTruthy());

    fireEvent.change(screen.getByLabelText(/Filter by status/i), {
      target: { value: 'confirmed' },
    });

    await waitFor(() => expect(screen.getByText('Page 1')).toBeTruthy());
    expect(mockWhere).toHaveBeenCalledWith('status', '==', 'confirmed');
    // The filtered fetch started from the first page (no new cursor).
    expect(mockStartAfter).toHaveBeenCalledTimes(1);
  });

  it('does not paginate when the first page is not full', async () => {
    mockGetDocs.mockResolvedValue({ docs: docs(3) });
    renderPage();
    await waitFor(() => expect(screen.getByText('ORD-001')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Next' }).disabled).toBe(true);
  });

  it('pauses pagination while a status mutation is pending (F5)', async () => {
    mockGetDocs.mockResolvedValue({ docs: docs(21) });
    // Callable never resolves: the mutation stays pending.
    mockHttpsCallable.mockReturnValue(vi.fn(() => new Promise(() => {})));
    renderPage();
    await waitFor(() => expect(screen.getByText('ORD-001')).toBeTruthy());

    fireEvent.change(screen.getByLabelText(/Update status for ORD-001/i), {
      target: { value: 'confirmed' },
    });

    await waitFor(() => {
      expect(screen.getByText(/pagination paused/i)).toBeTruthy();
    });
    expect(screen.getByRole('button', { name: 'Next' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Previous' }).disabled).toBe(true);
  });
});
