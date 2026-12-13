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
  majorStringToMinor: (whole, fraction = '') =>
    Number(whole) * 100 + Number((fraction || '').padEnd(2, '0')),
}));

const deliveryState = vi.hoisted(() => ({ value: null, fetch: null }));

vi.mock('../hooks/useDeliveryConfig', () => ({
  useDeliveryConfig: () => deliveryState.value,
  fetchDeliveryConfig: (...args) => deliveryState.fetch(...args),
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
    const activeConfig = {
      active: true,
      currency: 'PKR',
      feeMinor: 15000,
      coverage: {
        mode: 'allowlist',
        cities: [{ city: 'Lahore', areas: ['Gulberg'] }],
      },
    };
    deliveryState.value = {
      config: activeConfig,
      loading: false,
      error: null,
      reload: vi.fn(),
    };
    // Submission re-reads the configuration; default to the displayed one.
    deliveryState.fetch = vi.fn().mockResolvedValue(activeConfig);
  });

  it('shows subtotal, delivery fee and final COD total when configured', () => {
    renderCheckout();
    expect(screen.getByText('Subtotal')).toBeTruthy();
    // Also appears on the item line (2 x 29999).
    expect(screen.getAllByText('Rs 59998').length).toBeGreaterThan(0);
    expect(screen.getByText('Delivery fee')).toBeTruthy();
    expect(screen.getByText('Rs 15000')).toBeTruthy();
    // 59998 + 15000
    expect(screen.getByText('Rs 74998')).toBeTruthy();
  });

  it('keeps checkout unavailable when delivery is not configured', () => {
    deliveryState.value = { config: null, loading: false, error: null };
    renderCheckout();
    expect(screen.getByText(/Delivery is not configured yet/i)).toBeTruthy();
    expect(screen.getByText(/not free/i)).toBeTruthy();
    const btns = screen.getAllByRole('button', { name: /Place Order/i });
    expect(btns[0].disabled).toBe(true);
    // Never an assumed zero fee.
    expect(screen.queryByText('Rs 0')).toBeNull();
  });

  it('fails closed for an active zero-fee configuration', () => {
    deliveryState.value = {
      config: {
        active: true,
        currency: 'PKR',
        feeMinor: 0,
        coverage: { mode: 'allowlist', cities: [{ city: 'Lahore', areas: [] }] },
      },
      loading: false,
      error: null,
    };
    renderCheckout();
    expect(screen.getByText(/Delivery is not configured yet/i)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Place Order/i })[0].disabled).toBe(true);
  });

  it('warns when the entered city is not covered', () => {
    renderCheckout();
    fireEvent.change(screen.getByLabelText(/City/i), { target: { value: 'Multan' } });
    expect(screen.getByText(/may not be available in Multan/i)).toBeTruthy();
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

  // --- F1: accurate configuration errors ---

  it('shows an accurate unavailable message when the configuration read fails', () => {
    deliveryState.value = {
      config: null,
      loading: false,
      error: new Error('internal firebase detail'),
      reload: vi.fn(),
    };
    renderCheckout();
    expect(screen.getByText(/temporarily unavailable/i)).toBeTruthy();
    // Must not claim the configuration is simply missing.
    expect(screen.queryByText(/Delivery is not configured yet/i)).toBeNull();
    // Must not leak the internal error text.
    expect(document.body.textContent).not.toMatch(/internal firebase detail/);
  });

  it('retries a failed configuration read', () => {
    const reload = vi.fn();
    deliveryState.value = { config: null, loading: false, error: new Error('boom'), reload };
    renderCheckout();
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('shows the not-configured message for an inactive configuration', () => {
    deliveryState.value = {
      config: { active: false, currency: 'PKR', coverage: { mode: 'allowlist', cities: [] } },
      loading: false,
      error: null,
      reload: vi.fn(),
    };
    renderCheckout();
    expect(screen.getByText(/Delivery is not configured yet/i)).toBeTruthy();
  });

  // --- F2: total consistency at submission ---

  it('does not submit when the delivery fee changed since display', async () => {
    deliveryState.fetch.mockResolvedValue({
      active: true,
      currency: 'PKR',
      feeMinor: 20000,
      coverage: { mode: 'allowlist', cities: [{ city: 'Lahore', areas: ['Gulberg'] }] },
    });
    renderCheckout();
    fillValidForm();
    fireEvent.click(screen.getAllByRole('button', { name: /Place Order/i })[0]);

    await waitFor(() => {
      expect(screen.getByText(/delivery fee changed to Rs 20000/i)).toBeTruthy();
    });
    expect(mockCreateOrder).not.toHaveBeenCalled();
    expect(deliveryState.value.reload).toHaveBeenCalled();
  });

  it('does not submit when the fresh configuration read fails', async () => {
    deliveryState.fetch.mockRejectedValue(new Error('offline'));
    renderCheckout();
    fillValidForm();
    fireEvent.click(screen.getAllByRole('button', { name: /Place Order/i })[0]);

    await waitFor(() => {
      expect(screen.getByText(/temporarily unavailable/i)).toBeTruthy();
    });
    expect(mockCreateOrder).not.toHaveBeenCalled();
  });

  it('never sends client financial fields and treats the server snapshot as authoritative', async () => {
    mockCreateOrder.mockResolvedValue({
      ok: true,
      orderId: 'order-9',
      // Server snapshot differs from the displayed total.
      order: { subtotalMinor: 59998, deliveryFeeMinor: 18000, totalMinor: 77998 },
    });
    renderCheckout();
    fillValidForm();
    fireEvent.click(screen.getAllByRole('button', { name: /Place Order/i })[0]);

    await waitFor(() => expect(mockClearCart).toHaveBeenCalled());
    const payload = mockCreateOrder.mock.calls[0][0];
    expect(Object.keys(payload).sort()).toEqual(['delivery', 'idempotencyKey']);
    expect(payload.delivery).not.toHaveProperty('deliveryFeeMinor');
    expect(payload.delivery).not.toHaveProperty('totalMinor');
  });
});
