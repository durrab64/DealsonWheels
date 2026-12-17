import React from 'react';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

const authState = vi.hoisted(() => ({
  user: { id: 'user-1', email: 'user@example.com' },
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: authState.user, openLogin: vi.fn() }),
}));

const hookState = vi.hoisted(() => ({
  value: { orders: [], loading: false, error: null, uid: 'user-1' },
}));

vi.mock('../hooks/useCustomerOrders', () => ({
  useCustomerOrders: () => hookState.value,
}));

const returnsState = vi.hoisted(() => ({
  value: { cases: [], refundsByCase: {}, loading: false, error: null },
}));

vi.mock('../hooks/useCustomerReturns', () => ({
  useCustomerReturns: () => returnsState.value,
}));

import NotificationsPage from './NotificationsPage';
import { READ_STATE_KEY } from '../data/notificationReadState';

const renderPage = () =>
  render(
    <MemoryRouter>
      <NotificationsPage />
    </MemoryRouter>
  );

const ts = (ms) => ({ toMillis: () => ms });

const orderWithHistory = () => ({
  id: 'order-1',
  orderId: 'ORD-001',
  paymentStatus: 'unpaid',
  statusHistory: [
    { status: 'pending', at: ts(1000) },
    { status: 'confirmed', at: ts(2000) },
  ],
});

describe('NotificationsPage', () => {
  beforeEach(() => {
    authState.user = { id: 'user-1', email: 'user@example.com' };
    hookState.value = { orders: [], loading: false, error: null, uid: 'user-1' };
    returnsState.value = {
      cases: [],
      refundsByCase: {},
      caseHistoryByCase: {},
      refundHistoryByCase: {},
      historyErrors: {},
      loading: false,
      error: null,
    };
    localStorage.clear();
  });

  it('warns when return history could not be loaded', () => {
    returnsState.value = {
      ...returnsState.value,
      historyErrors: { 'case-1': 'permission-denied' },
    };
    renderPage();
    expect(screen.getByText(/may be incomplete/i)).toBeTruthy();
  });

  afterEach(() => cleanup());

  it('prompts unauthenticated visitors to sign in', () => {
    authState.user = null;
    renderPage();
    expect(screen.getByText(/Please sign in/i)).toBeTruthy();
  });

  it('shows a loading state', () => {
    hookState.value = { orders: [], loading: true, error: null, uid: 'user-1' };
    renderPage();
    expect(screen.getByText(/Loading/i)).toBeTruthy();
  });

  it('shows an error state', () => {
    hookState.value = { orders: [], loading: false, error: new Error('offline'), uid: 'user-1' };
    renderPage();
    expect(screen.getByRole('alert').textContent).toMatch(/offline/);
  });

  it('shows an empty state', () => {
    renderPage();
    expect(screen.getByText(/No notifications yet/i)).toBeTruthy();
  });

  it('renders derived notifications newest first with order links', () => {
    hookState.value = { orders: [orderWithHistory()], loading: false, error: null, uid: 'user-1' };
    renderPage();
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toMatch(/Order confirmed/i);
    expect(items[1].textContent).toMatch(/Order placed/i);
    const links = screen.getAllByRole('link', { name: /View order ORD-001/i });
    expect(links).toHaveLength(2);
    expect(links[0].getAttribute('href')).toBe('/orders/order-1');
  });

  it('includes return and refund events without sensitive details', () => {
    returnsState.value = {
      cases: [{
        id: 'case-1', orderId: 'order-1', productName: 'Wheel A',
        status: 'resolved', resolution: { type: 'refund_due' },
        updatedAt: { toMillis: () => 3000 },
      }],
      refundsByCase: {
        'case-1': {
          status: 'paid', approvedAmountMinor: 29999,
          referenceMasked: '****1234', method: 'bank_transfer',
          updatedAt: { toMillis: () => 4000 },
        },
      },
      loading: false,
      error: null,
    };
    localStorage.clear();
    renderPage();
    expect(screen.getByText(/Return case resolved/i)).toBeTruthy();
    expect(screen.getByText(/refund as sent - receipt is not yet confirmed/i)).toBeTruthy();
    // Sensitive reference details are never surfaced.
    expect(document.body.textContent).not.toMatch(/\*\*\*\*1234|bank_transfer/);
  });

  it('labels events without a timestamp instead of inventing one', () => {
    hookState.value = {
      orders: [{ id: 'o', orderId: 'ORD-9', statusHistory: [{ status: 'pending' }] }],
      loading: false,
      error: null,
      uid: 'user-1',
    };
    renderPage();
    expect(screen.getByText(/Date unavailable/i)).toBeTruthy();
  });

  it('tracks unread state and marks all as read on this device', async () => {
    hookState.value = { orders: [orderWithHistory()], loading: false, error: null, uid: 'user-1' };
    renderPage();
    expect(screen.getByText('2 unread')).toBeTruthy();

    screen.getByRole('button', { name: /Mark all as read/i }).click();

    await waitFor(() => {
      expect(screen.getByText('0 unread')).toBeTruthy();
    });
    const stored = JSON.parse(localStorage.getItem(READ_STATE_KEY));
    expect(stored).toHaveLength(2);
    expect(stored.every((id) => typeof id === 'string')).toBe(true);
  });

  it('restores read state from this device', () => {
    localStorage.setItem(
      READ_STATE_KEY,
      JSON.stringify(['order-1:history:0', 'order-1:history:1'])
    );
    hookState.value = { orders: [orderWithHistory()], loading: false, error: null, uid: 'user-1' };
    renderPage();
    expect(screen.getByText('0 unread')).toBeTruthy();
  });

  it('keeps a legacy status read mark applied to the matching history event', () => {
    returnsState.value = {
      ...returnsState.value,
      cases: [{ id: 'case-1', orderId: 'order-1', productName: 'Wheel A', status: 'inspected' }],
      caseHistoryByCase: {
        'case-1': [
          { id: 'e1', action: 'approved', toStatus: 'approved', at: { toMillis: () => 1 } },
          { id: 'e2', action: 'inspected', toStatus: 'inspected', at: { toMillis: () => 2 } },
        ],
      },
    };
    // Pre-CP6.1.2 read mark for the then-current status.
    localStorage.setItem(READ_STATE_KEY, JSON.stringify(['case-1:case:inspected']));

    renderPage();

    expect(screen.getByText('1 unread')).toBeTruthy();
    expect(document.querySelectorAll('.notification-item.read')).toHaveLength(1);
    expect(document.querySelectorAll('.notification-item.unread')).toHaveLength(1);
  });

  it('tolerates corrupted read state', () => {
    localStorage.setItem(READ_STATE_KEY, 'not-json');
    hookState.value = { orders: [orderWithHistory()], loading: false, error: null, uid: 'user-1' };
    renderPage();
    expect(screen.getByText('2 unread')).toBeTruthy();
  });
});
