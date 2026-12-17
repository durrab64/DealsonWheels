import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

const mockUser = { uid: 'admin-1', email: 'admin@example.com', admin: true };
const mockOpenLogin = vi.fn();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser, openLogin: mockOpenLogin, isLoading: false }),
}));

// Hoisted mutable holders: vi.mock factories run before module scope, so the
// per-test values must live in a hoisted object.
const holders = vi.hoisted(() => ({
  getDocResult: null,
  getDocError: null,
  getDocPending: false,
  callable: null,
}));

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  doc: vi.fn((db, col, id) => ({ id, path: `${col}/${id}` })),
  getDoc: () => {
    if (holders.getDocPending) return new Promise(() => {});
    if (holders.getDocError) return Promise.reject(holders.getDocError);
    return Promise.resolve(holders.getDocResult);
  },
  collection: vi.fn(() => 'returnRequests'),
  query: vi.fn((...args) => ({ args })),
  where: vi.fn(() => 'where'),
  getDocs: vi.fn(async () => ({ docs: [] })),
}));

vi.mock('firebase/functions', () => ({
  getFunctions: vi.fn(() => ({})),
  httpsCallable: vi.fn(() => (...args) => holders.callable(...args)),
}));

vi.mock('../firebase/config.js', () => ({
  app: {},
}));

vi.mock('../data/money', () => ({
  formatMoney: (m) => `Rs ${m.amountMinor}`,
  createMoney: (n) => ({ currency: 'PKR', amountMinor: n }),
}));

import { getDocs } from 'firebase/firestore';
import AdminOrderDetailPage from './AdminOrderDetailPage';

const renderPage = (orderId = 'order-1') =>
  render(
    <MemoryRouter initialEntries={[`/admin/orders/${orderId}`]}>
      <Routes>
        <Route path="/admin/orders/:orderId" element={<AdminOrderDetailPage />} />
      </Routes>
    </MemoryRouter>
  );

const mockOrder = {
  orderId: 'ORD-001',
  status: 'pending',
  paymentMethod: 'cod',
  paymentStatus: 'unpaid',
  totalMinor: 29999,
  customerUid: 'user-1',
  createdAt: { toDate: () => new Date('2026-01-01') },
  items: [{ productName: 'Wheel A', quantity: 2, lineTotalMinor: 59998 }],
  delivery: {
    recipientName: 'Test User',
    phone: '03001234567',
    address: '123 Main St',
    city: 'Lahore',
    area: 'Gulberg',
  },
  statusHistory: [
    { status: 'pending', at: { toDate: () => new Date('2026-01-01') }, by: 'system' },
  ],
};

const loadedOrder = (overrides = {}) => ({
  exists: () => true,
  id: 'order-1',
  data: () => ({ ...mockOrder, ...overrides }),
});

const selectStatus = (value) =>
  fireEvent.change(screen.getByLabelText(/Update status/i), { target: { value } });

const clickUpdate = () =>
  fireEvent.click(screen.getByRole('button', { name: /Update Status/i }));

describe('AdminOrderDetailPage', () => {
  beforeEach(() => {
    holders.getDocResult = loadedOrder();
    holders.getDocError = null;
    holders.getDocPending = false;
    holders.callable = vi.fn().mockResolvedValue({ data: { ok: true } });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows loading state initially', () => {
    holders.getDocPending = true;
    renderPage();
    expect(screen.getByText(/Loading/i)).toBeTruthy();
  });

  it('renders order details when order exists', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/ORD-001/i)).toBeTruthy();
    });
  });

  it('shows the order return case summary and a link to the returns workflow', async () => {
    getDocs.mockResolvedValueOnce({
      docs: [
        {
          id: 'case-1',
          data: () => ({
            productName: 'Wheel A',
            quantity: 2,
            status: 'inspected',
            inspection: { quantityReceived: 2 },
          }),
        },
      ],
    });
    renderPage();
    await waitFor(() => expect(screen.getByText(/Return Requests/i)).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Wheel A')).toBeTruthy());
    expect(screen.getByText('inspected')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: /Open returns workflow/i }).getAttribute('href')
    ).toBe('/admin/returns');
  });

  it('shows error when order not found', async () => {
    holders.getDocResult = { exists: () => false };
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/not found/i)).toBeTruthy();
    });
  });

  it('shows error on fetch failure', async () => {
    holders.getDocError = new Error('Network failure');
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/Network failure/i)).toBeTruthy();
    });
  });

  it('renders the payment record with the collected amount', async () => {
    holders.getDocResult = loadedOrder({
      paymentStatus: 'collected',
      paymentCollectedAmountMinor: 29999,
      paymentCollectedBy: 'admin-1',
      paymentCollectedAt: { toDate: () => new Date('2026-01-03') },
    });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/Payment Record/i)).toBeTruthy();
    });
    expect(screen.getByText('Rs 29999')).toBeTruthy();
    expect(screen.getByText(/Collected by: admin-1/i)).toBeTruthy();
  });

  it('marks historical collected orders without a recorded amount', async () => {
    holders.getDocResult = loadedOrder({ paymentStatus: 'collected' });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/not recorded \(historical order\)/i)).toBeTruthy();
    });
  });

  it('does not fabricate operational timeline events', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/Operational Timeline/i)).toBeTruthy();
    });
    expect(screen.getByText(/No operational events recorded/i)).toBeTruthy();
    expect(screen.queryByText(/Dispatched:/i)).toBeNull();
  });

  it('renders only real operational events with timestamps and reasons', async () => {
    holders.getDocResult = loadedOrder({
      status: 'cancelled',
      shippedAt: { toDate: () => new Date('2026-01-02') },
      cancelledAt: { toDate: () => new Date('2026-01-03') },
      cancellationReason: 'Customer refused',
    });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/Dispatched:/i)).toBeTruthy();
    });
    expect(screen.getByText(/Cancelled:/i)).toBeTruthy();
    expect(screen.getByText(/Customer refused/i)).toBeTruthy();
    expect(screen.queryByText(/Delivered:/i)).toBeNull();
  });

  it('performs a successful status update', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText(/ORD-001/i)).toBeTruthy());

    selectStatus('confirmed');
    clickUpdate();

    await waitFor(() => {
      expect(screen.getByText(/Status updated to Confirmed/i)).toBeTruthy();
    });
    expect(holders.callable).toHaveBeenCalledWith({
      orderId: 'order-1',
      newStatus: 'confirmed',
      reason: '',
    });
  });

  it('reports a failed status update and keeps the order visible', async () => {
    holders.callable = vi.fn().mockRejectedValue(new Error('Server error'));
    renderPage();
    await waitFor(() => expect(screen.getByText(/ORD-001/i)).toBeTruthy());

    selectStatus('confirmed');
    clickUpdate();

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/Server error/i);
    });
    expect(screen.getByText(/ORD-001/i)).toBeTruthy();
  });

  it('shows a pending state while the mutation runs', async () => {
    holders.callable = vi.fn(() => new Promise(() => {}));
    renderPage();
    await waitFor(() => expect(screen.getByText(/ORD-001/i)).toBeTruthy());

    selectStatus('confirmed');
    clickUpdate();

    await waitFor(() => {
      const button = screen.getByRole('button', { name: /Updating/i });
      expect(button.disabled).toBe(true);
    });
  });

  it('prevents duplicate submissions while pending', async () => {
    holders.callable = vi.fn(() => new Promise(() => {}));
    renderPage();
    await waitFor(() => expect(screen.getByText(/ORD-001/i)).toBeTruthy());

    selectStatus('confirmed');
    clickUpdate();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Updating/i }).disabled).toBe(true);
    });
    // A second click on the disabled control must not invoke the callable.
    fireEvent.click(screen.getByRole('button', { name: /Updating/i }));

    expect(holders.callable).toHaveBeenCalledTimes(1);
  });

  it('requires a reason before rejecting an order', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText(/ORD-001/i)).toBeTruthy());

    selectStatus('rejected');
    expect(screen.getByLabelText(/Reason/i)).toBeTruthy();
  });

  it('confirms COD collection with the trusted order total', async () => {
    holders.getDocResult = loadedOrder({ status: 'delivered' });
    renderPage();
    await waitFor(() => expect(screen.getByText(/ORD-001/i)).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: /Confirm COD Collection/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/administrator attestation/i)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: /Confirm collection/i }));

    await waitFor(() => {
      expect(screen.getByText(/Payment collection confirmed/i)).toBeTruthy();
    });
    expect(holders.callable).toHaveBeenCalledWith({
      orderId: 'order-1',
      amountMinor: 29999,
    });
  });

  it('reports a failed COD collection', async () => {
    holders.getDocResult = loadedOrder({ status: 'delivered' });
    holders.callable = vi.fn().mockRejectedValue(new Error('Collection failed'));
    renderPage();
    await waitFor(() => expect(screen.getByText(/ORD-001/i)).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: /Confirm COD Collection/i }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /Confirm collection/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/Collection failed/i);
    });
  });

  it('cancelling the COD dialog performs no collection', async () => {
    holders.getDocResult = loadedOrder({ status: 'delivered' });
    renderPage();
    await waitFor(() => expect(screen.getByText(/ORD-001/i)).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: /Confirm COD Collection/i }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(holders.callable).not.toHaveBeenCalled();
  });

  it('hides the COD collection action once collected', async () => {
    holders.getDocResult = loadedOrder({ paymentStatus: 'collected' });
    renderPage();
    await waitFor(() => expect(screen.getByText(/ORD-001/i)).toBeTruthy());
    expect(screen.queryByText(/Confirm COD Collection/i)).toBeNull();
  });

  it('does not offer COD collection before delivery', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText(/ORD-001/i)).toBeTruthy());
    expect(screen.queryByText(/Confirm COD Collection/i)).toBeNull();
    expect(screen.getByText(/COD collection can be confirmed after delivery/i)).toBeTruthy();
  });
});
