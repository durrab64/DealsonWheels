import React from 'react';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

const authState = vi.hoisted(() => ({
  user: { uid: 'admin-1', email: 'admin@example.com', admin: true },
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: authState.user, openLogin: vi.fn() }),
}));

const mockGetDocs = vi.fn();
const mockWhere = vi.fn();
const mockOrderBy = vi.fn();
const mockLimit = vi.fn();

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  collection: vi.fn(() => 'orders-collection'),
  query: vi.fn((...args) => ({ args })),
  where: (...args) => mockWhere(...args),
  orderBy: (...args) => mockOrderBy(...args),
  limit: (...args) => mockLimit(...args),
  getDocs: (...args) => mockGetDocs(...args),
}));

vi.mock('../firebase/config.js', () => ({
  app: {},
}));

vi.mock('../data/money', () => ({
  formatMoney: (m) => `Rs ${m.amountMinor}`,
  createMoney: (n) => ({ currency: 'PKR', amountMinor: n }),
}));

import AdminPaymentsPage from './AdminPaymentsPage';

const renderPage = () =>
  render(
    <MemoryRouter>
      <AdminPaymentsPage />
    </MemoryRouter>
  );

const makeDoc = (id, data) => ({
  id,
  data: () => data,
});

const collectedOrder = (id, amountMinor) => ({
  orderId: `ORD-${id}`,
  status: 'completed',
  totalMinor: amountMinor,
  paymentStatus: 'collected',
  paymentCollectedAmountMinor: amountMinor,
  paymentCollectedAt: { toDate: () => new Date('2026-01-02') },
  paymentCollectedBy: 'admin-1',
  createdAt: { toDate: () => new Date('2026-01-01') },
});

describe('AdminPaymentsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.user = { uid: 'admin-1', email: 'admin@example.com', admin: true };
    mockWhere.mockReturnValue('where-clause');
    mockOrderBy.mockReturnValue('orderby-clause');
    mockLimit.mockReturnValue('limit-clause');
  });

  afterEach(() => cleanup());

  it('shows loading state initially', () => {
    mockGetDocs.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByText(/Loading/i)).toBeTruthy();
  });

  it('shows sign-in prompt when unauthenticated', () => {
    authState.user = null;
    renderPage();
    expect(screen.getByText(/Please sign in/i)).toBeTruthy();
  });

  it('shows access denied for non-admin', () => {
    authState.user = { uid: 'user-1', email: 'user@example.com' };
    renderPage();
    expect(screen.getByText(/Access denied/i)).toBeTruthy();
  });

  it('shows the empty ledger state', async () => {
    mockGetDocs.mockResolvedValue({ docs: [] });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/No collected COD payments/i)).toBeTruthy();
    });
  });

  it('shows an error when the ledger query fails', async () => {
    mockGetDocs.mockRejectedValue(new Error('Network error'));
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/Network error/i)).toBeTruthy();
    });
  });

  it('renders collected payments and derives the total from stored amounts', async () => {
    mockGetDocs.mockResolvedValue({
      docs: [
        makeDoc('1', collectedOrder('001', 1000)),
        makeDoc('2', collectedOrder('002', 2500)),
      ],
    });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('ORD-001')).toBeTruthy();
    });
    expect(screen.getByText('ORD-002')).toBeTruthy();
    const totalLine = screen.getByText(/Recorded collected total/i).parentElement.textContent;
    expect(totalLine).toContain('Rs 3500');
    expect(totalLine).toContain('2 orders');
    // The total is explicitly scoped to the latest displayed records.
    expect(totalLine).toContain('latest 100');
    expect(totalLine).toMatch(/not lifetime revenue/i);
  });

  it('distinguishes historical collections without a recorded amount', async () => {
    mockGetDocs.mockResolvedValue({
      docs: [
        makeDoc('1', collectedOrder('001', 1000)),
        makeDoc('2', {
          ...collectedOrder('002', 999),
          paymentCollectedAmountMinor: undefined,
        }),
      ],
    });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/Not recorded/i)).toBeTruthy();
    });
    const totalLine = screen.getByText(/Recorded collected total/i).parentElement.textContent;
    // Only the known amount contributes to the total.
    expect(totalLine).toContain('Rs 1000');
    expect(screen.getByText(/1 collected order.*have no recorded/i)).toBeTruthy();
  });

  it('queries only collected orders with a limit', async () => {
    mockGetDocs.mockResolvedValue({ docs: [] });
    renderPage();
    await waitFor(() => {
      expect(mockGetDocs).toHaveBeenCalled();
    });
    expect(mockWhere).toHaveBeenCalledWith('paymentStatus', '==', 'collected');
    expect(mockOrderBy).toHaveBeenCalledWith('createdAt', 'desc');
    expect(mockLimit).toHaveBeenCalled();
  });
});
