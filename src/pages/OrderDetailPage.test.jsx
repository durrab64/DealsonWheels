import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';

const mockUser = { uid: 'user-1', email: 'test@example.com' };
const mockOpenLogin = vi.fn();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser, openLogin: mockOpenLogin }),
}));

const mockGetDoc = vi.fn();

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  doc: vi.fn((db, col, id) => ({ id, path: `${col}/${id}` })),
  getDoc: (...args) => mockGetDoc(...args),
}));

vi.mock('../firebase/config.js', () => ({
  app: {},
}));

vi.mock('../data/money', () => ({
  formatMoney: (m) => `Rs ${m.amountMinor}`,
  createMoney: (n) => ({ currency: 'PKR', amountMinor: n }),
}));

import OrderDetailPage from './OrderDetailPage';

const renderPage = (orderId = 'order-1') =>
  render(
    <MemoryRouter initialEntries={[`/orders/${orderId}`]}>
      <Routes>
        <Route path="/orders/:orderId" element={<OrderDetailPage />} />
      </Routes>
    </MemoryRouter>
  );

describe('OrderDetailPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows loading state initially', () => {
    mockGetDoc.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByText(/Loading/i)).toBeTruthy();
  });

  it('renders order details when order exists', async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      id: 'order-1',
      data: () => ({
        orderId: 'ORD-001',
        status: 'pending',
        paymentMethod: 'cod',
        paymentStatus: 'unpaid',
        totalMinor: 29999,
        createdAt: { toDate: () => new Date('2026-01-01') },
        customerUid: 'user-1',
        items: [
          { productName: 'Wheel A', quantity: 2, lineTotalMinor: 59998 },
        ],
        delivery: {
          recipientName: 'Test User',
          phone: '03001234567',
          address: '123 Main St',
          city: 'Lahore',
          area: 'Gulberg',
        },
      }),
    });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/ORD-001/i)).toBeTruthy();
    });
    expect(screen.getByText(/pending/i)).toBeTruthy();
    expect(screen.getByText(/unpaid/i)).toBeTruthy();
  });

  it('shows error when order not found', async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => false,
    });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/not found/i)).toBeTruthy();
    });
  });

  it('shows access denied for another customer order', async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      id: 'order-2',
      data: () => ({
        orderId: 'ORD-002',
        status: 'pending',
        paymentMethod: 'cod',
        paymentStatus: 'unpaid',
        totalMinor: 19999,
        customerUid: 'other-user',
        items: [],
        delivery: {},
      }),
    });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/Access denied/i)).toBeTruthy();
    });
  });

  it('shows error on fetch failure', async () => {
    mockGetDoc.mockRejectedValue(new Error('Network failure'));
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/Network failure/i)).toBeTruthy();
    });
  });
});
