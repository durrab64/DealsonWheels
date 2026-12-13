import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useOrderHistory } from '../hooks/useOrderHistory';
import { formatMoney, createMoney } from '../data/money';
import { statusLabel } from '../data/orderStatus';
import './OrderHistoryPage.css';

const OrderHistoryPage = () => {
  const { user, openLogin } = useAuth();
  const navigate = useNavigate();
  // Verified identity only: never a client-supplied UID.
  const uid = user?.uid || user?.id || null;
  const { orders, loading, error, page, hasMore, next, previous } = useOrderHistory(uid);

  if (!user) {
    return (
      <div className="order-history-page">
        <h1>Order History</h1>
        <p>Please sign in to view your orders.</p>
        <button onClick={openLogin}>Sign In</button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="order-history-page">
        <h1>Order History</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="order-history-page">
        <h1>Order History</h1>
        <p className="error" role="alert">{error.message || 'Failed to load orders'}</p>
      </div>
    );
  }

  if (orders.length === 0) {
    return (
      <div className="order-history-page">
        <h1>Order History</h1>
        {page > 0 ? (
          <p>No more orders on this page.</p>
        ) : (
          <p>You have no orders yet.</p>
        )}
        {page > 0 && (
          <button onClick={previous}>Previous page</button>
        )}
        {page === 0 && (
          <button onClick={() => navigate('/')}>Start Shopping</button>
        )}
      </div>
    );
  }

  return (
    <div className="order-history-page">
      <h1>Order History</h1>
      <ul className="order-list">
        {orders.map((order) => (
          <li key={order.id} className="order-card" onClick={() => navigate(`/orders/${order.id}`)}>
            <div className="order-header">
              <span className="order-ref">{order.orderId}</span>
              <span className="order-status">{statusLabel(order.status)}</span>
            </div>
            <div className="order-meta">
              <span>{order.createdAt?.toDate?.()?.toLocaleDateString() || '—'}</span>
              <span>{formatMoney(createMoney(order.totalMinor || 0))}</span>
            </div>
            <div className="order-payment">
              <span>{order.paymentMethod || 'cod'} — {order.paymentStatus || 'unpaid'}</span>
            </div>
          </li>
        ))}
      </ul>

      <nav className="order-history-pagination" aria-label="Order history pages">
        <button type="button" onClick={previous} disabled={page === 0 || loading}>
          Previous
        </button>
        <span aria-live="polite">Page {page + 1}</span>
        <button type="button" onClick={next} disabled={!hasMore || loading}>
          Next
        </button>
      </nav>
    </div>
  );
};

export default OrderHistoryPage;
