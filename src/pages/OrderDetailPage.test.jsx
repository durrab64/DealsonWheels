import React from 'react';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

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
  collection: vi.fn(() => 'returnRequests'),
  query: vi.fn((...args) => ({ args })),
  where: vi.fn(() => 'where'),
  getDocs: vi.fn(async () => ({ docs: [] })),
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

  afterEach(() => cleanup());

  it('shows the recorded delivery fee and total', async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      id: 'order-77',
      data: () => ({
        orderId: 'ORD-077',
        status: 'delivered',
        paymentMethod: 'cod',
        paymentStatus: 'collected',
        paymentCollectedAmountMinor: 104444,
        subtotalMinor: 100444,
        deliveryFeeMinor: 4000,
        totalMinor: 104444,
        customerUid: 'user-1',
        items: [],
        delivery: {},
      }),
    });
    renderPage('order-77');
    await waitFor(() => expect(screen.getByText(/ORD-077/)).toBeTruthy());
    expect(screen.getByText(/Rs 4000/)).toBeTruthy();
    expect(screen.getAllByText(/Rs 104444/).length).toBeGreaterThan(0);
  });

  it('shows "Not recorded" for historical orders without a fee snapshot', async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      id: 'order-88',
      data: () => ({
        orderId: 'ORD-088',
        status: 'delivered',
        paymentMethod: 'cod',
        paymentStatus: 'unpaid',
        totalMinor: 55555,
        customerUid: 'user-1',
        items: [],
        delivery: {},
      }),
    });
    renderPage('order-88');
    await waitFor(() => expect(screen.getByText(/ORD-088/)).toBeTruthy());
    expect(screen.getByText(/Delivery fee:/).textContent).toMatch(/Not recorded/);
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

  it('offers a return request for a delivered order inside the window', async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      id: 'order-99',
      data: () => ({
        orderId: 'ORD-099',
        status: 'delivered',
        paymentMethod: 'cod',
        paymentStatus: 'unpaid',
        totalMinor: 1000,
        customerUid: 'user-1',
        deliveredAt: { toMillis: () => Date.now() - 1000 },
        items: [
          { productId: 'p1', productName: 'Wheel', quantity: 1, unitPriceMinor: 1000, lineTotalMinor: 1000 },
        ],
        delivery: {},
      }),
    });
    renderPage('order-99');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Request a return/i })).toBeTruthy();
    });
    expect(screen.getByText(/seven calendar days/i)).toBeTruthy();
  });

  it('explains that returns are unavailable before delivery', async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      id: 'order-55',
      data: () => ({
        orderId: 'ORD-055',
        status: 'shipped',
        paymentMethod: 'cod',
        paymentStatus: 'unpaid',
        totalMinor: 1000,
        customerUid: 'user-1',
        items: [],
        delivery: {},
      }),
    });
    renderPage('order-55');
    await waitFor(() => {
      expect(screen.getByText(/available after your order is delivered/i)).toBeTruthy();
    });
  });
});
