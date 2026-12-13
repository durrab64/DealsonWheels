import React from 'react';
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

const authState = vi.hoisted(() => ({
  user: { uid: 'admin-1', email: 'admin@example.com', admin: true },
  isLoading: false,
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: authState.user,
    isLoading: authState.isLoading,
    openLogin: vi.fn(),
  }),
}));

const loader = vi.hoisted(() => ({ fn: vi.fn() }));

vi.mock('../data/adminOverview', () => ({
  loadOrderOverview: (...args) => loader.fn(...args),
}));

import AdminOverviewPage from './AdminOverviewPage';
import { ORDER_STATUSES } from '../data/orderStatus';

const emptyOverview = {
  total: 0,
  statusCounts: Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0])),
  pending: 0,
  deliveredTotal: 0,
  deliveredCod: 0,
  deliveredCodCollected: 0,
  deliveredCodUnpaid: 0,
  deliveredCodUnclassified: 0,
  deliveredNonCodOrUnattributed: 0,
  unclassified: 0,
};

const populatedOverview = {
  total: 9,
  statusCounts: {
    ...emptyOverview.statusCounts,
    pending: 2,
    confirmed: 1,
    delivered: 4,
    completed: 1,
    cancelled: 1,
  },
  pending: 2,
  deliveredTotal: 4,
  deliveredCod: 2,
  deliveredCodCollected: 1,
  deliveredCodUnpaid: 0,
  deliveredCodUnclassified: 1,
  deliveredNonCodOrUnattributed: 2,
  unclassified: 0,
};

const renderPage = () =>
  render(
    <MemoryRouter>
      <AdminOverviewPage />
    </MemoryRouter>
  );

describe('AdminOverviewPage', () => {
  beforeEach(() => {
    authState.user = { uid: 'admin-1', email: 'admin@example.com', admin: true };
    authState.isLoading = false;
    loader.fn.mockReset();
    loader.fn.mockResolvedValue(populatedOverview);
  });

  afterEach(() => cleanup());

  it('shows a loading state while auth resolves', () => {
    authState.isLoading = true;
    renderPage();
    expect(screen.getByText(/Loading/i)).toBeTruthy();
  });

  it('asks unauthenticated visitors to sign in', () => {
    authState.user = null;
    renderPage();
    expect(screen.getByText(/Please sign in/i)).toBeTruthy();
  });

  it('denies non-admin users', () => {
    authState.user = { uid: 'user-1', email: 'user@example.com' };
    renderPage();
    expect(screen.getByText(/Access denied/i)).toBeTruthy();
    expect(loader.fn).not.toHaveBeenCalled();
  });

  it('shows a loading state while counts are computed', () => {
    loader.fn.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByText(/Loading counts/i)).toBeTruthy();
  });

  it('shows an explicit error instead of a misleading zero', async () => {
    loader.fn.mockRejectedValue(new Error('Aggregation failed'));
    renderPage();
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/Aggregation failed/);
    });
    expect(screen.queryByText('Total orders')).toBeNull();
  });

  it('retries after a failure', async () => {
    loader.fn.mockRejectedValueOnce(new Error('Aggregation failed'));
    loader.fn.mockResolvedValueOnce(populatedOverview);
    renderPage();
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    await waitFor(() => expect(screen.getByText('Total orders')).toBeTruthy());
    expect(loader.fn).toHaveBeenCalledTimes(2);
  });

  it('renders the total and the pending confirmations count', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText('Total orders')).toBeTruthy());
    expect(screen.getByText('Total orders').parentElement.textContent).toContain('9');
    expect(
      screen.getByText('Pending confirmations').parentElement.textContent
    ).toContain('2');
  });

  it('represents every one of the 11 lifecycle statuses', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText('Lifecycle status')).toBeTruthy());
    const bodyText = document.body.textContent.toLowerCase();
    for (const status of ORDER_STATUSES) {
      const expected =
        status === 'pending' ? 'pending review' : status.replace(/_/g, ' ');
      expect(bodyText).toContain(expected);
    }
    expect(ORDER_STATUSES).toHaveLength(11);
  });

  it('maps status counts correctly', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText('Lifecycle status')).toBeTruthy());
    const items = screen.getByText('Lifecycle status').parentElement.querySelectorAll('li');
    const map = Object.fromEntries(
      [...items].map((li) => [li.firstChild.textContent, li.lastChild.textContent])
    );
    expect(map['Pending review']).toBe('2');
    expect(map['Confirmed']).toBe('1');
    expect(map['Delivered']).toBe('4');
    expect(map['Completed']).toBe('1');
    expect(map['Cancelled']).toBe('1');
    expect(map['Shipped']).toBe('0');
  });

  it('reports the COD breakdown scoped to explicit COD orders', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText('Delivered COD detail')).toBeTruthy());
    expect(screen.getByText(/only orders explicitly marked as COD/i)).toBeTruthy();
    expect(screen.getByText('Recorded as collected')).toBeTruthy();
    expect(screen.getByText('Explicitly unpaid')).toBeTruthy();
    expect(screen.getByText('Other or missing payment status')).toBeTruthy();
    expect(screen.getByText(/neither assumed unpaid nor/i)).toBeTruthy();
  });

  it('shows the COD-not-collected card using only COD figures', async () => {
    renderPage();
    await waitFor(() =>
      expect(screen.getByText(/Delivered COD, payment not recorded as collected/i)).toBeTruthy()
    );
    const card = screen.getByText(/Delivered COD, payment not recorded as collected/i).parentElement;
    // deliveredCodUnpaid (0) + deliveredCodUnclassified (1)
    expect(card.textContent).toContain('1');
    expect(card.textContent).toContain('of 2 delivered COD orders');
  });

  it('reports delivered non-COD or unattributed orders separately', async () => {
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByText(/Delivered orders not attributed to COD/i).length).toBeGreaterThan(0)
    );
    const card = screen.getAllByText(/Delivered orders not attributed to COD/i)[0].parentElement;
    expect(card.textContent).toContain('2');
    expect(card.textContent).toContain('of 4 delivered (all methods)');
    expect(
      screen.getByText(/explicit non-COD payment method and\s+delivered orders with a missing or unrecognized/i)
    ).toBeTruthy();
  });

  it('never claims that all delivered orders are COD', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText('Delivered COD detail')).toBeTruthy());
    expect(document.body.textContent).not.toMatch(/all delivered orders are COD/i);
    expect(screen.getAllByText(/not attributed to COD/i).length).toBeGreaterThan(0);
  });

  it('flags statuses outside the approved lifecycle', async () => {
    loader.fn.mockResolvedValue({ ...populatedOverview, unclassified: 1 });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/outside the approved lifecycle/i)).toBeTruthy();
    });
  });

  it('shows the historical completeness warning', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText('Completeness warning')).toBeTruthy());
    expect(screen.getByText(/Historical lifecycle metadata may be incomplete/i)).toBeTruthy();
    expect(screen.getByText(/not a lifetime financial or accounting report/i)).toBeTruthy();
    expect(screen.getByText(/production order mutations are operational/i)).toBeTruthy();
  });

  it('renders a successful empty collection as zeros', async () => {
    loader.fn.mockResolvedValue(emptyOverview);
    renderPage();
    await waitFor(() => expect(screen.getByText('Total orders')).toBeTruthy());
    const totalCard = screen.getByText('Total orders').parentElement;
    expect(totalCard.textContent).toContain('0');
  });
});
