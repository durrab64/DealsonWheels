import React from 'react';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

const authState = vi.hoisted(() => ({
  user: { uid: 'admin-1', email: 'admin@example.com', admin: true },
  isLoading: false,
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: authState.user, isLoading: authState.isLoading, openLogin: vi.fn() }),
}));

const firestoreMocks = vi.hoisted(() => ({
  getDocs: vi.fn(),
  setDoc: vi.fn(),
  addDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
}));

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  collection: vi.fn(() => 'orders-collection'),
  query: vi.fn((...args) => ({ args })),
  orderBy: vi.fn(() => 'orderby'),
  limit: vi.fn(() => 'limit'),
  getDocs: (...args) => firestoreMocks.getDocs(...args),
  setDoc: (...args) => firestoreMocks.setDoc(...args),
  addDoc: (...args) => firestoreMocks.addDoc(...args),
  updateDoc: (...args) => firestoreMocks.updateDoc(...args),
  deleteDoc: (...args) => firestoreMocks.deleteDoc(...args),
}));

vi.mock('../firebase/config.js', () => ({ app: {} }));

import AdminAttentionPage from './AdminAttentionPage';

const renderPage = () =>
  render(
    <MemoryRouter>
      <AdminAttentionPage />
    </MemoryRouter>
  );

const doc = (id, data) => ({ id, data: () => data });

describe('AdminAttentionPage', () => {
  beforeEach(() => {
    authState.user = { uid: 'admin-1', email: 'admin@example.com', admin: true };
    authState.isLoading = false;
    firestoreMocks.getDocs.mockReset();
    firestoreMocks.setDoc.mockReset();
    firestoreMocks.addDoc.mockReset();
    firestoreMocks.updateDoc.mockReset();
    firestoreMocks.deleteDoc.mockReset();
  });

  afterEach(() => cleanup());

  it('shows a loading state while auth resolves', () => {
    authState.isLoading = true;
    renderPage();
    expect(screen.getByText(/Loading/i)).toBeTruthy();
  });

  it('denies non-admin users', () => {
    authState.user = { uid: 'user-1', email: 'user@example.com' };
    renderPage();
    expect(screen.getByText(/Access denied/i)).toBeTruthy();
  });

  it('asks unauthenticated visitors to sign in', () => {
    authState.user = null;
    renderPage();
    expect(screen.getByText(/Please sign in/i)).toBeTruthy();
  });

  it('shows a loading state for the order query', () => {
    firestoreMocks.getDocs.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByText(/Loading/i)).toBeTruthy();
  });

  it('shows an error when the query fails', async () => {
    firestoreMocks.getDocs.mockRejectedValue(new Error('Network error'));
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/Network error/i)).toBeTruthy();
    });
  });

  it('explains that the view is a limited attention snapshot', async () => {
    firestoreMocks.getDocs.mockResolvedValue({ docs: [] });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/Attention snapshot only/i)).toBeTruthy();
    });
    expect(screen.getByText(/older unresolved orders may not appear/i)).toBeTruthy();
    expect(screen.getByText(/not a complete outstanding-orders report/i)).toBeTruthy();
  });

  it('shows the clear state when nothing needs attention', async () => {
    firestoreMocks.getDocs.mockResolvedValue({
      docs: [doc('o1', { orderId: 'ORD-1', status: 'processing', paymentStatus: 'unpaid' })],
    });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/Nothing needs attention/i)).toBeTruthy();
    });
  });

  it('groups orders into the three attention categories with links', async () => {
    firestoreMocks.getDocs.mockResolvedValue({
      docs: [
        doc('o1', { orderId: 'ORD-1', status: 'pending' }),
        doc('o2', { orderId: 'ORD-2', status: 'delivery_failed', deliveryFailureReason: 'Nobody home' }),
        doc('o3', { orderId: 'ORD-3', status: 'delivered', paymentStatus: 'unpaid' }),
        doc('o4', { orderId: 'ORD-4', status: 'completed', paymentStatus: 'collected' }),
      ],
    });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/Orders awaiting review \(1\)/i)).toBeTruthy();
    });
    expect(screen.getByText(/Delivery failures requiring resolution \(1\)/i)).toBeTruthy();
    expect(screen.getByText(/Delivered orders awaiting COD collection \(1\)/i)).toBeTruthy();

    expect(screen.getByRole('link', { name: 'ORD-1' }).getAttribute('href')).toBe('/admin/orders/o1');
    expect(screen.getByText(/Nobody home/)).toBeTruthy();
  });

  it('performs no Firestore writes', async () => {
    firestoreMocks.getDocs.mockResolvedValue({
      docs: [doc('o1', { orderId: 'ORD-1', status: 'pending' })],
    });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/Orders awaiting review/i)).toBeTruthy();
    });
    expect(firestoreMocks.setDoc).not.toHaveBeenCalled();
    expect(firestoreMocks.addDoc).not.toHaveBeenCalled();
    expect(firestoreMocks.updateDoc).not.toHaveBeenCalled();
    expect(firestoreMocks.deleteDoc).not.toHaveBeenCalled();
  });
});
