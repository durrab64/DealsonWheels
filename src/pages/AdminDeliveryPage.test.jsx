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

const svc = vi.hoisted(() => ({ fetch: vi.fn(), save: vi.fn() }));

vi.mock('../hooks/useDeliveryConfig', () => ({
  fetchDeliveryConfig: (...args) => svc.fetch(...args),
  saveDeliveryConfig: (...args) => svc.save(...args),
}));

import AdminDeliveryPage from './AdminDeliveryPage';

const renderPage = () =>
  render(
    <MemoryRouter>
      <AdminDeliveryPage />
    </MemoryRouter>
  );

const activeConfig = () => ({
  active: true,
  currency: 'PKR',
  feeMinor: 15050,
  coverage: {
    mode: 'allowlist',
    cities: [{ city: 'Lahore', areas: ['Gulberg'] }],
  },
  updatedAt: { toDate: () => new Date('2026-12-13') },
  updatedBy: 'admin-1',
});

describe('AdminDeliveryPage', () => {
  beforeEach(() => {
    authState.user = { uid: 'admin-1', email: 'admin@example.com', admin: true };
    authState.isLoading = false;
    svc.fetch.mockReset();
    svc.save.mockReset();
    svc.fetch.mockResolvedValue(null);
    svc.save.mockResolvedValue({});
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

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

  it('shows the not-configured state with no invented cities or fee', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText(/Not configured/i)).toBeTruthy());
    expect(screen.getByText(/No cities configured/i)).toBeTruthy();
    expect(screen.getByLabelText(/Flat delivery fee/i).value).toBe('');
  });

  it('shows the inactive draft state', async () => {
    svc.fetch.mockResolvedValue({ active: false, coverage: { cities: [] } });
    renderPage();
    await waitFor(() => expect(screen.getByText(/Inactive draft/i)).toBeTruthy());
  });

  it('shows the active state and existing configuration', async () => {
    svc.fetch.mockResolvedValue(activeConfig());
    renderPage();
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toMatch(/^Active/)
    );
    expect(screen.getByLabelText(/Flat delivery fee/i).value).toBe('150.50');
    expect(screen.getByDisplayValue('Lahore')).toBeTruthy();
    expect(screen.getByDisplayValue('Gulberg')).toBeTruthy();
  });

  it('shows a load error with retry', async () => {
    svc.fetch.mockRejectedValue(new Error('permission-denied'));
    renderPage();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/permission-denied/));
    svc.fetch.mockResolvedValue(null);
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    await waitFor(() => expect(screen.getByText(/Not configured/i)).toBeTruthy());
  });

  it('rejects an invalid fee before saving', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText(/Not configured/i)).toBeTruthy());
    fireEvent.change(screen.getByLabelText(/Flat delivery fee/i), { target: { value: '-5' } });
    fireEvent.click(screen.getByRole('button', { name: /Activate delivery/i }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/non-negative/i));
    expect(svc.save).not.toHaveBeenCalled();
  });

  it('adds and removes cities and areas', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText(/Not configured/i)).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: /Add city/i }));
    fireEvent.change(screen.getByLabelText(/^City$/i), { target: { value: 'Lahore' } });
    fireEvent.click(screen.getByRole('button', { name: /Add area/i }));
    fireEvent.change(screen.getByLabelText(/^Area$/i), { target: { value: 'Gulberg' } });

    expect(screen.getByDisplayValue('Lahore')).toBeTruthy();
    expect(screen.getByDisplayValue('Gulberg')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Remove$/i }));
    expect(screen.queryByDisplayValue('Gulberg')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Remove city/i }));
    expect(screen.queryByDisplayValue('Lahore')).toBeNull();
  });

  it('does not activate when the confirmation is declined', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText(/Not configured/i)).toBeTruthy());
    fireEvent.change(screen.getByLabelText(/Flat delivery fee/i), { target: { value: '250' } });
    fireEvent.click(screen.getByRole('button', { name: /Add city/i }));
    fireEvent.change(screen.getByLabelText(/^City$/i), { target: { value: 'Lahore' } });
    fireEvent.click(screen.getByRole('button', { name: /Activate delivery/i }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(svc.save).not.toHaveBeenCalled();
  });

  it('activates with a confirmed valid configuration', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText(/Not configured/i)).toBeTruthy());
    fireEvent.change(screen.getByLabelText(/Flat delivery fee/i), { target: { value: '250' } });
    fireEvent.click(screen.getByRole('button', { name: /Add city/i }));
    fireEvent.change(screen.getByLabelText(/^City$/i), { target: { value: 'Lahore' } });
    fireEvent.click(screen.getByRole('button', { name: /Activate delivery/i }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Customers will be charged/i)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Activate' }));

    await waitFor(() => expect(svc.save).toHaveBeenCalledTimes(1));
    const [draft, uid] = svc.save.mock.calls[0];
    expect(draft.active).toBe(true);
    expect(draft.feeInput).toBe('250');
    expect(uid).toBe('admin-1');
    await waitFor(() =>
      expect(screen.getByText(/Delivery configuration activated/i)).toBeTruthy()
    );
  });

  it('shows a save failure', async () => {
    svc.save.mockRejectedValue(new Error('permission-denied'));
    renderPage();
    await waitFor(() => expect(screen.getByText(/Not configured/i)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /Save draft/i }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/permission-denied/));
  });
});
