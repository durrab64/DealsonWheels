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
    localStorage.clear();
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

  it('tolerates corrupted read state', () => {
    localStorage.setItem(READ_STATE_KEY, 'not-json');
    hookState.value = { orders: [orderWithHistory()], loading: false, error: null, uid: 'user-1' };
    renderPage();
    expect(screen.getByText('2 unread')).toBeTruthy();
  });
});
