import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

const cart = vi.hoisted(() => ({ value: null }));

vi.mock('../context/CartContext', () => ({
  useCart: () => cart.value,
}));

vi.mock('./GuestCartRecovery', () => ({ default: () => null }));

import CartDrawer from './CartDrawer';

const money = (amountMinor) => ({ currency: 'PKR', amountMinor });

const cartState = (overrides = {}) => ({
  isCartOpen: true,
  setIsCartOpen: vi.fn(),
  cartItems: [
    {
      id: 'prod-a',
      name: 'Wheel A',
      image: '/images/wheels/chrome_racing_rim_black.png',
      quantity: 2,
      unitPrice: money(29999),
      priceStatus: 'resolved',
    },
  ],
  removeFromCart: vi.fn(),
  updateQuantity: vi.fn(),
  cartTotals: { subtotal: money(59998), total: money(59998) },
  cartHydrated: true,
  isHydrating: false,
  ...overrides,
});

const renderDrawer = () =>
  render(
    <MemoryRouter>
      <CartDrawer />
    </MemoryRouter>
  );

describe('CartDrawer image fallback', () => {
  beforeEach(() => {
    cart.value = cartState();
  });

  afterEach(() => cleanup());

  it('renders the product image when the URL is valid', () => {
    renderDrawer();
    const img = screen.getByAltText('Wheel A');
    expect(img.tagName).toBe('IMG');
    // Cart content and interactions remain present.
    expect(screen.getByText('Wheel A')).toBeTruthy();
    expect(screen.getByText('Rs 299.99')).toBeTruthy();
  });

  it('shows a fallback for a missing image URL', () => {
    cart.value = cartState({
      cartItems: [{ ...cartState().cartItems[0], image: undefined }],
    });
    renderDrawer();
    expect(screen.queryByAltText('Wheel A')).toBeNull();
    const fallback = screen.getByRole('img', { name: 'Wheel A' });
    expect(fallback.tagName).toBe('DIV');
  });

  it('shows a fallback when the image fails to load', () => {
    renderDrawer();
    fireEvent.error(screen.getByAltText('Wheel A'));
    expect(screen.queryByAltText('Wheel A')).toBeNull();
    expect(screen.getByRole('img', { name: 'Wheel A' }).tagName).toBe('DIV');
  });
});
