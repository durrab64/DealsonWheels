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
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  addDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
}));

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  collection: vi.fn((_db, name) => name),
  query: vi.fn((...args) => ({ args })),
  orderBy: vi.fn(() => 'orderby'),
  limit: vi.fn(() => 'limit'),
  doc: vi.fn((_db, ...segments) => ({ path: segments.join('/') })),
  getDocs: (...args) => firestoreMocks.getDocs(...args),
  getDoc: (...args) => firestoreMocks.getDoc(...args),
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

describe('AdminAttentionPage', () => {
  const docsFor = ({ orders = [], cases = [] }) => {
    firestoreMocks.getDocs.mockImplementation(async (q) => {
      const name = q.args[0];
      const list = name === 'returnRequests' ? cases : orders;
      return { docs: list.map((item) => ({ id: item.id, data: () => item })) };
    });
  };

  beforeEach(() => {
    authState.user = { uid: 'admin-1', email: 'admin@example.com', admin: true };
    authState.isLoading = false;
    firestoreMocks.getDocs.mockReset();
    firestoreMocks.getDoc.mockReset();
    firestoreMocks.getDoc.mockResolvedValue({ exists: () => false });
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
    expect(screen.getByText(/older unresolved items may not appear/i)).toBeTruthy();
    expect(screen.getByText(/not a complete outstanding-work report/i)).toBeTruthy();
  });

  it('shows the clear state when nothing needs attention', async () => {
    docsFor({
      orders: [{ id: 'o1', orderId: 'ORD-1', status: 'processing', paymentStatus: 'unpaid' }],
      cases: [{ id: 'c1', status: 'rejected' }],
    });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/Nothing needs attention/i)).toBeTruthy();
    });
  });

  it('groups orders into the three attention categories with links', async () => {
    docsFor({
      orders: [
        { id: 'o1', orderId: 'ORD-1', status: 'pending' },
        { id: 'o2', orderId: 'ORD-2', status: 'delivery_failed', deliveryFailureReason: 'Nobody home' },
        { id: 'o3', orderId: 'ORD-3', status: 'delivered', paymentStatus: 'unpaid' },
        { id: 'o4', orderId: 'ORD-4', status: 'completed', paymentStatus: 'collected' },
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

  it('surfaces return and refund stages with distinct labels', async () => {
    docsFor({
      cases: [
        { id: 'c1', productName: 'Wheel A', status: 'requested' },
        { id: 'c2', productName: 'Wheel B', status: 'approved' },
        { id: 'c3', productName: 'Wheel C', status: 'inspected' },
        { id: 'c4', productName: 'Wheel D', status: 'resolved', resolution: { type: 'refund_due' } },
        { id: 'c5', productName: 'Wheel E', status: 'resolved', resolution: { type: 'refund_due' } },
      ],
    });
    firestoreMocks.getDoc.mockImplementation(async (ref) =>
      ref.path === 'returnRequests/c5/refunds/c5'
        ? { exists: () => true, data: () => ({ status: 'paid' }) }
        : { exists: () => false }
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/Return requests awaiting review \(1\)/i)).toBeTruthy();
    });
    expect(screen.getByText(/Approved returns awaiting receipt\/inspection \(1\)/i)).toBeTruthy();
    expect(screen.getByText(/Inspected cases awaiting resolution \(1\)/i)).toBeTruthy();
    expect(screen.getByText(/Refunds pending payment recording \(1\)/i)).toBeTruthy();
    expect(screen.getByText(/Refunds recorded as sent - awaiting receipt confirmation \(1\)/i)).toBeTruthy();
    expect(screen.getByText(/administrator attestation, not bank verification/i)).toBeTruthy();
  });

  it('performs no Firestore writes', async () => {
    docsFor({ orders: [{ id: 'o1', orderId: 'ORD-1', status: 'pending' }] });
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
