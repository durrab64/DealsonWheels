import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getFirestore, doc, getDoc } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from '../firebase/config.js';
import { formatMoney, createMoney } from '../data/money';
import './AdminOrderDetailPage.css';

const db = getFirestore(app);
const functions = getFunctions(app, 'asia-south1');

const AdminOrderDetailPage = () => {
  const { orderId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionPending, setActionPending] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [actionSuccess, setActionSuccess] = useState(null);

  const isAdmin = user?.admin === true || user?.token?.admin === true;

  useEffect(() => {
    if (!user || !isAdmin) {
      setLoading(false);
      return;
    }
    fetchOrder();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isAdmin, orderId]);

  const fetchOrder = async () => {
    setLoading(true);
    setError(null);
    try {
      const snap = await getDoc(doc(db, 'orders', orderId));
      if (!snap.exists()) {
        setError('Order not found.');
        return;
      }
      setOrder({ id: snap.id, ...snap.data() });
    } catch (err) {
      setError(err.message || 'Failed to load order');
    } finally {
      setLoading(false);
    }
  };

  const handleStatusUpdate = async (newStatus) => {
    setActionPending(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const callable = httpsCallable(functions, 'updateOrderStatus');
      await callable({ orderId, newStatus });
      setActionSuccess(`Status updated to ${newStatus}`);
      await fetchOrder();
    } catch (err) {
      setActionError(err?.message || 'Status update failed');
    } finally {
      setActionPending(false);
    }
  };

  const handleConfirmPayment = async () => {
    if (!window.confirm('Confirm COD payment collection for this order?')) return;
    setActionPending(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const callable = httpsCallable(functions, 'confirmPaymentCollection');
      await callable({ orderId });
      setActionSuccess('Payment collection confirmed');
      await fetchOrder();
    } catch (err) {
      setActionError(err?.message || 'Payment confirmation failed');
    } finally {
      setActionPending(false);
    }
  };

  if (!user) {
    return (
      <div className="admin-order-detail-page">
        <h1>Order Details</h1>
        <p>Please sign in.</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="admin-order-detail-page">
        <h1>Order Details</h1>
        <p>Access denied. Admin privileges required.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="admin-order-detail-page">
        <h1>Order Details</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="admin-order-detail-page">
        <h1>Order Details</h1>
        <p className="error">{error}</p>
        <button onClick={() => navigate('/admin/orders')}>Back to Orders</button>
      </div>
    );
  }

  if (!order) return null;

  const STATUSES = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'];

  return (
    <div className="admin-order-detail-page">
      <button onClick={() => navigate('/admin/orders')}>← Back to Orders</button>
      <h1>Order {order.orderId}</h1>

      {actionError && <div className="action-error">{actionError}</div>}
      {actionSuccess && <div className="action-success">{actionSuccess}</div>}

      <div className="order-section">
        <h2>Status</h2>
        <p>Current: <strong>{order.status}</strong></p>
        <p>Payment: <strong>{order.paymentStatus}</strong></p>
        <div className="status-actions">
          <label htmlFor="new-status">Update status:</label>
          <select
            id="new-status"
            defaultValue={order.status}
            disabled={actionPending}
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <button
            onClick={() => {
              const sel = document.getElementById('new-status');
              handleStatusUpdate(sel.value);
            }}
            disabled={actionPending}
          >
            {actionPending ? 'Updating...' : 'Update Status'}
          </button>
        </div>
        {order.paymentStatus !== 'collected' && (
          <button
            onClick={handleConfirmPayment}
            disabled={actionPending}
            className="confirm-payment-btn"
          >
            {actionPending ? 'Processing...' : 'Confirm COD Collection'}
          </button>
        )}
      </div>

      <div className="order-section">
        <h2>Customer</h2>
        <p>UID: {order.customerUid}</p>
      </div>

      <div className="order-section">
        <h2>Delivery</h2>
        <p>{order.delivery?.recipientName}</p>
        <p>{order.delivery?.phone}</p>
        <p>{order.delivery?.address}</p>
        <p>{order.delivery?.city}, {order.delivery?.area}</p>
        {order.delivery?.instructions && <p>Instructions: {order.delivery.instructions}</p>}
      </div>

      <div className="order-section">
        <h2>Items</h2>
        <ul className="order-items">
          {order.items?.map((item, idx) => (
            <li key={idx} className="order-item">
              <span>{item.productName} × {item.quantity}</span>
              <span>{formatMoney(createMoney(item.lineTotalMinor))}</span>
            </li>
          ))}
        </ul>
        <div className="order-total">
          <strong>Total:</strong> {formatMoney(createMoney(order.totalMinor))}
        </div>
      </div>

      <div className="order-section">
        <h2>Status History</h2>
        <ul className="status-history">
          {order.statusHistory?.map((h, idx) => (
            <li key={idx}>
              {h.status} — {h.at?.toDate?.()?.toLocaleString() || '—'} (by {h.by})
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};

export default AdminOrderDetailPage;
