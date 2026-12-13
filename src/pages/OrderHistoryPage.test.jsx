import React from 'react';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

const mockUser = { uid: 'user-1', email: 'test@example.com' };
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

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  collection: (...args) => mockCollection(...args),
  query: (...args) => mockQuery(...args),
  where: (...args) => mockWhere(...args),
  orderBy: (...args) => mockOrderBy(...args),
  limit: (...args) => mockLimit(...args),
  startAfter: (...args) => mockStartAfter(...args),
  getDocs: (...args) => mockGetDocs(...args),
  doc: vi.fn(),
  getDoc: vi.fn(),
}));

vi.mock('../firebase/config.js', () => ({
  app: {},
}));

vi.mock('../data/money', () => ({
  formatMoney: (m) => `Rs ${m.amountMinor}`,
  createMoney: (n) => ({ currency: 'PKR', amountMinor: n }),
}));

import OrderHistoryPage from './OrderHistoryPage';

const renderPage = () =>
  render(
    <MemoryRouter>
      <OrderHistoryPage />
    </MemoryRouter>
  );

const makeDoc = (id) => ({
  id,
  data: () => ({
    orderId: `ORD-${id}`,
    status: 'pending',
    paymentStatus: 'unpaid',
    totalMinor: 1000,
    createdAt: { toDate: () => new Date('2026-01-01') },
    customerUid: 'user-1',
  }),
});

describe('OrderHistoryPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCollection.mockReturnValue('orders-collection');
    mockWhere.mockReturnValue('where-clause');
    mockOrderBy.mockReturnValue('orderby-clause');
    mockLimit.mockImplementation((n) => ({ limit: n }));
    mockStartAfter.mockImplementation((c) => ({ startAfter: c }));
    mockQuery.mockReturnValue('query');
  });

  afterEach(() => cleanup());

  it('shows loading state initially', () => {
    mockGetDocs.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByText(/Loading/i)).toBeTruthy();
  });

  it('shows empty state when no orders', async () => {
    mockGetDocs.mockResolvedValue({ docs: [] });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/no orders/i)).toBeTruthy();
    });
  });

  it('renders order list when orders exist', async () => {
    mockGetDocs.mockResolvedValue({ docs: [makeDoc('order-1')] });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('ORD-order-1')).toBeTruthy();
    });
  });

  it('shows error state on fetch failure', async () => {
    mockGetDocs.mockRejectedValue(new Error('Network error'));
    renderPage();
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/Network error/i);
    });
  });

  it('queries with a page limit and renders navigation boundaries', async () => {
    mockGetDocs.mockResolvedValue({ docs: [makeDoc('order-1')] });
    renderPage();
    await waitFor(() => expect(screen.getByText('ORD-order-1')).toBeTruthy());

    expect(mockLimit).toHaveBeenCalledWith(21); // page size + 1
    expect(mockWhere).toHaveBeenCalledWith('customerUid', '==', 'user-1');
    expect(mockOrderBy).toHaveBeenCalledWith('createdAt', 'desc');
    expect(screen.getByRole('button', { name: 'Previous' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Next' }).disabled).toBe(true);
    expect(screen.getByText('Page 1')).toBeTruthy();
  });
});
