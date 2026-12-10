import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { createOrder } from '../data/orderService';
import { formatMoney, multiplyMoney, createMoney } from '../data/money';
import { partitionCartItems, isCartItemUnavailable, UNAVAILABLE_MANAGED_MESSAGE } from '../data/cartAvailability';
import './CheckoutPage.css';

const CheckoutPage = () => {
  const { cartItems, cartTotal, clearCart } = useCart();
  const { user, openLogin } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    recipientName: '',
    phone: '',
    city: '',
    area: '',
    address: '',
    instructions: '',
  });
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState(null);

  // Managed products cannot be purchased: the trusted server catalog does
  // not know them. Existing entries are preserved and block submission until
  // the customer removes them.
  const { unavailable } = partitionCartItems(cartItems);
  const hasUnavailable = unavailable.length > 0;

  const validate = () => {
    const e = {};
    if (!form.recipientName.trim()) e.recipientName = 'Name is required';
    if (!form.phone.trim()) e.phone = 'Phone is required';
    else {
      const digits = form.phone.replace(/\D/g, '');
      if (digits.length < 10 || digits.length > 15) e.phone = 'Invalid phone number';
    }
    if (!form.city.trim()) e.city = 'City is required';
    if (!form.area.trim()) e.area = 'Area is required';
    if (!form.address.trim()) e.address = 'Address is required';
    else if (form.address.trim().length < 10) e.address = 'Address too short';
    return e;
  };

  const handleChange = (field) => (e) => {
    setForm((prev) => ({ ...prev, [field]: e.target.value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    if (!user) {
      openLogin();
      return;
    }

    if (cartItems.length === 0) {
      setServerError('Your cart is empty.');
      return;
    }

    if (hasUnavailable) {
      setServerError(
        `${UNAVAILABLE_MANAGED_MESSAGE} Remove unavailable items from your cart to continue.`
      );
      return;
    }

    setSubmitting(true);
    setServerError(null);

    try {
      const idempotencyKey = `checkout-${user.uid || user.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const result = await createOrder({
        delivery: {
          recipientName: form.recipientName.trim(),
          phone: form.phone.trim(),
          city: form.city.trim(),
          area: form.area.trim(),
          address: form.address.trim(),
          instructions: form.instructions.trim(),
        },
        idempotencyKey,
      });

      if (result.ok) {
        clearCart();
        navigate(`/orders/${result.orderId}`);
      } else {
        setServerError('Order creation failed. Please try again.');
      }
    } catch (err) {
      setServerError(err?.message || 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!user) {
    return (
      <div className="checkout-page">
        <div className="checkout-container">
          <h1>Checkout</h1>
          <p>Please sign in to continue checkout.</p>
          <button onClick={openLogin}>Sign In</button>
        </div>
      </div>
    );
  }

  if (cartItems.length === 0) {
    return (
      <div className="checkout-page">
        <div className="checkout-container">
          <h1>Checkout</h1>
          <p>Your cart is empty.</p>
          <button onClick={() => navigate('/cart')}>Go to Cart</button>
        </div>
      </div>
    );
  }

  return (
    <div className="checkout-page">
      <div className="checkout-container">
        <h1>Checkout</h1>

        <div className="checkout-grid">
          {/* Order summary */}
          <div className="checkout-summary">
            <h2>Order Summary</h2>
            <ul className="checkout-items">
              {cartItems.map((item) => (
                <li key={item.id} className="checkout-item">
                  <span>
                    {item.name} × {item.quantity}
                    {isCartItemUnavailable(item) && (
                      <span className="text-amber-400 text-xs block" role="status">
                        {UNAVAILABLE_MANAGED_MESSAGE}
                      </span>
                    )}
                  </span>
                  <span>{item.unitPrice ? formatMoney(multiplyMoney(item.unitPrice, item.quantity)) : '—'}</span>
                </li>
              ))}
            </ul>
            <div className="checkout-total">
              <strong>Total (COD)</strong>
              <strong>{formatMoney(createMoney(cartTotal))}</strong>
            </div>
            <p className="checkout-payment-note">Payment: Cash on Delivery</p>
          </div>

          {/* Delivery form */}
          <form className="checkout-form" onSubmit={handleSubmit}>
            <h2>Delivery Details</h2>

            <div className="form-group">
              <label htmlFor="recipientName">Recipient Name *</label>
              <input
                id="recipientName"
                type="text"
                value={form.recipientName}
                onChange={handleChange('recipientName')}
                disabled={submitting}
              />
              {errors.recipientName && <span className="error">{errors.recipientName}</span>}
            </div>

            <div className="form-group">
              <label htmlFor="phone">Phone Number *</label>
              <input
                id="phone"
                type="tel"
                value={form.phone}
                onChange={handleChange('phone')}
                disabled={submitting}
              />
              {errors.phone && <span className="error">{errors.phone}</span>}
            </div>

            <div className="form-group">
              <label htmlFor="city">City *</label>
              <input
                id="city"
                type="text"
                value={form.city}
                onChange={handleChange('city')}
                disabled={submitting}
              />
              {errors.city && <span className="error">{errors.city}</span>}
            </div>

            <div className="form-group">
              <label htmlFor="area">Area *</label>
              <input
                id="area"
                type="text"
                value={form.area}
                onChange={handleChange('area')}
                disabled={submitting}
              />
              {errors.area && <span className="error">{errors.area}</span>}
            </div>

            <div className="form-group">
              <label htmlFor="address">Complete Address *</label>
              <textarea
                id="address"
                value={form.address}
                onChange={handleChange('address')}
                disabled={submitting}
                rows={3}
              />
              {errors.address && <span className="error">{errors.address}</span>}
            </div>

            <div className="form-group">
              <label htmlFor="instructions">Delivery Instructions (optional)</label>
              <textarea
                id="instructions"
                value={form.instructions}
                onChange={handleChange('instructions')}
                disabled={submitting}
                rows={2}
              />
            </div>

            {serverError && <div className="server-error">{serverError}</div>}

            {hasUnavailable && (
              <div className="server-error" role="status">
                {UNAVAILABLE_MANAGED_MESSAGE} Remove unavailable items from your cart to place an order.
              </div>
            )}

            <button
              type="submit"
              className="checkout-submit"
              disabled={submitting || hasUnavailable}
            >
              {submitting ? 'Placing Order...' : 'Place Order (COD)'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default CheckoutPage;
