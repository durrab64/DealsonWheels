import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { productsById } from '../data/catalog/products.js';

const staticId = Object.keys(productsById)[0];

const mockOpenLogin = vi.fn();
const mockClearCart = vi.fn();
const mockCreateOrder = vi.fn();

let mockCartItems = [
  { id: staticId, productId: staticId, name: 'Wheel A', quantity: 2, unitPrice: { currency: 'PKR', amountMinor: 29999 }, priceStatus: 'resolved', source: 'catalog' },
];

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'user-1', email: 'test@example.com' }, openLogin: mockOpenLogin }),
}));

vi.mock('../context/CartContext', () => ({
  useCart: () => ({
    cartItems: mockCartItems,
    cartTotal: 59998,
    clearCart: mockClearCart,
  }),
}));

vi.mock('../data/orderService', () => ({
  createOrder: (...args) => mockCreateOrder(...args),
}));

vi.mock('../data/money', () => ({
  formatMoney: (m) => `Rs ${m.amountMinor}`,
  createMoney: (n) => ({ currency: 'PKR', amountMinor: n }),
  multiplyMoney: (m, q) => ({ currency: 'PKR', amountMinor: m.amountMinor * q }),
}));

import CheckoutPage from './CheckoutPage';
import { UNAVAILABLE_MANAGED_MESSAGE } from '../data/cartAvailability';

const renderCheckout = () =>
  render(
    <MemoryRouter>
      <CheckoutPage />
    </MemoryRouter>
  );

const fillValidForm = () => {
  fireEvent.change(screen.getByLabelText(/Recipient Name/i), { target: { value: 'Test' } });
  fireEvent.change(screen.getByLabelText(/Phone Number/i), { target: { value: '03001234567' } });
  fireEvent.change(screen.getByLabelText(/City/i), { target: { value: 'Lahore' } });
  fireEvent.change(screen.getByLabelText(/Area/i), { target: { value: 'Gulberg' } });
  fireEvent.change(screen.getByLabelText(/Complete Address/i), { target: { value: '123 Main St Long Enough' } });
};

describe('CheckoutPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCartItems = [
      { id: staticId, productId: staticId, name: 'Wheel A', quantity: 2, unitPrice: { currency: 'PKR', amountMinor: 29999 }, priceStatus: 'resolved', source: 'catalog' },
    ];
  });

  afterEach(() => cleanup());

  it('shows COD payment method', () => {
    renderCheckout();
    expect(screen.getByText(/Cash on Delivery/i)).toBeTruthy();
  });

  it('shows validation errors on empty submit', async () => {
    renderCheckout();
    const btns = screen.getAllByRole('button', { name: /Place Order/i });
    fireEvent.click(btns[0]);
    await waitFor(() => {
      expect(screen.getByText(/Name is required/i)).toBeTruthy();
    });
  });

  it('shows server error on failure', async () => {
    mockCreateOrder.mockRejectedValue(new Error('Server error'));
    renderCheckout();
    fillValidForm();
    const btns = screen.getAllByRole('button', { name: /Place Order/i });
    fireEvent.click(btns[0]);
    await waitFor(() => {
      expect(screen.getByText(/Server error/i)).toBeTruthy();
    });
  });

  it('clears cart on success', async () => {
    mockCreateOrder.mockResolvedValue({ ok: true, orderId: 'order-123' });
    renderCheckout();
    fillValidForm();
    const btns = screen.getAllByRole('button', { name: /Place Order/i });
    fireEvent.click(btns[0]);
    await waitFor(() => {
      expect(mockClearCart).toHaveBeenCalled();
    });
  });

  it('blocks submission when a managed product is in the cart', async () => {
    mockCartItems = [
      { id: staticId, productId: staticId, name: 'Wheel A', quantity: 1, unitPrice: { currency: 'PKR', amountMinor: 29999 }, priceStatus: 'resolved', source: 'catalog' },
      { id: 'managed-1', name: 'Managed Wheel', quantity: 1, managed: true, unitPrice: { currency: 'PKR', amountMinor: 100 }, priceStatus: 'resolved' },
    ];
    renderCheckout();
    fillValidForm();

    // Persistent notice is visible and the order cannot be placed.
    expect(screen.getAllByText(new RegExp(UNAVAILABLE_MANAGED_MESSAGE.slice(0, 30))).length).toBeGreaterThan(0);
    const btns = screen.getAllByRole('button', { name: /Place Order/i });
    expect(btns[0].disabled).toBe(true);
    expect(mockCreateOrder).not.toHaveBeenCalled();
  });

  it('keeps static items usable when no managed product is present', () => {
    renderCheckout();
    const btns = screen.getAllByRole('button', { name: /Place Order/i });
    expect(btns[0].disabled).toBe(false);
  });
});
