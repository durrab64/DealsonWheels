import React from 'react';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

const state = vi.hoisted(() => ({
  user: null,
  cartCount: 0,
  openLogin: vi.fn(),
  logout: vi.fn(),
  toggleCart: vi.fn(),
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: state.user,
    openLogin: state.openLogin,
    logout: state.logout,
    isAuthModalOpen: false,
  }),
}));

vi.mock('../context/CartContext', () => ({
  useCart: () => ({
    cartCount: state.cartCount,
    isCartOpen: false,
    toggleCart: state.toggleCart,
  }),
}));

vi.mock('../hooks/useManagedProducts', () => ({
  useManagedProducts: () => ({ managedProducts: [], managedLoading: false }),
}));

import Navbar from './Navbar';

const renderNavbar = () =>
  render(
    <MemoryRouter>
      <Navbar />
    </MemoryRouter>
  );

describe('Navbar', () => {
  beforeEach(() => {
    state.user = null;
    state.cartCount = 0;
    state.openLogin.mockReset();
    state.logout.mockReset();
    state.toggleCart.mockReset();
  });

  afterEach(() => cleanup());

  it('renders every primary destination with the existing routes', () => {
    renderNavbar();
    expect(screen.getAllByRole('link', { name: 'Home' })[0].getAttribute('href')).toBe('/');
    expect(screen.getAllByRole('link', { name: 'Buy & Sell' })[0].getAttribute('href')).toBe('/buy-sell');
    for (const label of ['Exterior', 'Interior', 'Tech Upgrades']) {
      expect(screen.getAllByRole('link', { name: new RegExp(label) })[0]).toBeTruthy();
    }
  });

  it('shows search suggestions and links to the full results page', async () => {
    renderNavbar();
    const input = screen.getByPlaceholderText('Search for upgrades...');
    fireEvent.change(input, { target: { value: 'wheel' } });

    expect(await screen.findByText(/View all results for/)).toBeTruthy();
    expect(screen.getByText(/Results?/)).toBeTruthy();
  });

  it('closes the search dropdown with Escape', async () => {
    renderNavbar();
    const input = screen.getByPlaceholderText('Search for upgrades...');
    fireEvent.change(input, { target: { value: 'wheel' } });
    await screen.findByText(/View all results for/);

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByText(/View all results for/)).toBeNull();
  });

  it('opens the login flow from the account control when signed out', () => {
    renderNavbar();
    fireEvent.click(screen.getByRole('button', { name: 'Account' }));
    expect(state.openLogin).toHaveBeenCalledTimes(1);
  });

  it('shows the account menu and signs out when signed in', async () => {
    state.user = { id: 'u1', name: 'Demo User', email: 'demo@example.test', avatarUrl: null };
    renderNavbar();

    fireEvent.click(screen.getByRole('button', { name: 'Account' }));
    expect(await screen.findByText('demo@example.test')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Sign Out/ }));
    expect(state.logout).toHaveBeenCalledTimes(1);
  });

  it('shows the cart count and opens the cart', () => {
    state.cartCount = 3;
    renderNavbar();
    const cartButton = screen.getByRole('button', { name: 'Open cart' });
    expect(cartButton.textContent).toContain('3');
    fireEvent.click(cartButton);
    expect(state.toggleCart).toHaveBeenCalledTimes(1);
  });

  it('opens the navigation drawer and closes it with Escape', async () => {
    renderNavbar();
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    const drawer = await screen.findByRole('dialog', { name: 'Mobile navigation' });
    expect(drawer).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close navigation menu' })).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps the drawer destinations intact', async () => {
    renderNavbar();
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    const drawer = await screen.findByRole('dialog', { name: 'Mobile navigation' });

    for (const label of ['Home', 'Buy & Sell', 'Cart', 'My Orders', 'Notifications', 'Admin Orders']) {
      expect(drawer.textContent).toContain(label);
    }
  });
});
