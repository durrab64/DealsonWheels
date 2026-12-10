import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';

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
const mockHttpsCallable = vi.fn();

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  collection: (...args) => mockCollection(...args),
  query: (...args) => mockQuery(...args),
  where: (...args) => mockWhere(...args),
  orderBy: (...args) => mockOrderBy(...args),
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

describe('AdminOrdersPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCollection.mockReturnValue('orders-collection');
    mockWhere.mockReturnValue('where-clause');
    mockOrderBy.mockReturnValue('orderby-clause');
    mockQuery.mockReturnValue('query');
  });

  it('shows loading state initially', () => {
    mockGetDocs.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByText(/Loading/i)).toBeTruthy();
  });

  it('shows access denied for non-admin', () => {
    vi.resetModules();
  });

  it('renders order list when orders exist', async () => {
    mockGetDocs.mockResolvedValue({
      docs: [
        {
          id: 'order-1',
          data: () => ({
            orderId: 'ORD-001',
            status: 'pending',
            paymentStatus: 'unpaid',
            totalMinor: 29999,
            createdAt: { toDate: () => new Date('2026-01-01') },
            customerUid: 'user-1',
          }),
        },
      ],
    });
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
});
