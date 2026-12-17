import React from 'react';
import { render, screen, waitFor, fireEvent, cleanup, within } from '@testing-library/react';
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

const mocks = vi.hoisted(() => ({
  getDocs: vi.fn(),
  deleteDoc: vi.fn(),
  setDoc: vi.fn(),
}));

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  collection: vi.fn(() => 'products'),
  doc: vi.fn((_db, collectionName, id) => ({ collection: collectionName, id })),
  getDocs: (...args) => mocks.getDocs(...args),
  setDoc: (...args) => mocks.setDoc(...args),
  deleteDoc: (...args) => mocks.deleteDoc(...args),
}));

vi.mock('../firebase/config.js', () => ({ app: {} }));

vi.mock('../data/providers/catalog/managedProvider', () => ({
  invalidateManagedProductsCache: vi.fn(),
}));

import AdminCatalogPage from './AdminCatalogPage';

const renderPage = () =>
  render(
    <MemoryRouter>
      <AdminCatalogPage />
    </MemoryRouter>
  );

const productDocs = () => ({
  docs: [
    {
      id: 'p1',
      data: () => ({
        name: 'Demo Product',
        categoryId: 'exterior',
        childId: 'wheels',
        priceMinor: 1000,
        image: '',
      }),
    },
  ],
});

const openDeleteDialog = async () => {
  await waitFor(() => expect(screen.getByText('Demo Product')).toBeTruthy());
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  return screen.findByRole('dialog');
};

describe('AdminCatalogPage delete confirmation', () => {
  beforeEach(() => {
    authState.user = { uid: 'admin-1', email: 'admin@example.com', admin: true };
    authState.isLoading = false;
    mocks.getDocs.mockReset();
    mocks.deleteDoc.mockReset();
    mocks.setDoc.mockReset();
    mocks.getDocs.mockResolvedValue(productDocs());
    mocks.deleteDoc.mockResolvedValue(undefined);
  });

  afterEach(() => cleanup());

  it('confirms deletion exactly once with the existing payload', async () => {
    renderPage();
    const dialog = await openDeleteDialog();
    expect(within(dialog).getByText(/permanently removed/i)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(mocks.deleteDoc).toHaveBeenCalledTimes(1));
    expect(mocks.deleteDoc).toHaveBeenCalledWith({ collection: 'products', id: 'p1' });
    // The list is reloaded after a successful delete.
    await waitFor(() => expect(mocks.getDocs).toHaveBeenCalledTimes(2));
  });

  it('cancels without deleting', async () => {
    renderPage();
    const dialog = await openDeleteDialog();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.deleteDoc).not.toHaveBeenCalled();
    expect(mocks.getDocs).toHaveBeenCalledTimes(1);
  });

  it('surfaces a backend deletion failure accessibly', async () => {
    mocks.deleteDoc.mockRejectedValue(new Error('permission-denied'));
    renderPage();
    const dialog = await openDeleteDialog();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toMatch(/permission-denied/)
    );
  });

  it('prevents duplicate deletion while one is pending', async () => {
    mocks.deleteDoc.mockReturnValue(new Promise(() => {}));
    renderPage();
    const dialog = await openDeleteDialog();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(within(screen.getByRole('dialog')).getByRole('button', { name: /Working/i }).disabled).toBe(true)
    );
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Working/i }));

    expect(mocks.deleteDoc).toHaveBeenCalledTimes(1);
  });
});
