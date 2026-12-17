import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getFirestore, doc, getDoc } from 'firebase/firestore';
import { app } from '../firebase/config.js';
import { formatMoney, createMoney } from '../data/money';
import { canCustomerCancel, statusLabel } from '../data/orderStatus';
import ReturnRequestSection from '../components/ReturnRequestSection';
import ConfirmDialog from '../components/ConfirmDialog';
import './OrderDetailPage.css';

const db = getFirestore(app);

const OrderDetailPage = () => {
  const { orderId } = useParams();
  const { user, openLogin } = useAuth();
  const navigate = useNavigate();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState(null);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    const fetchOrder = async () => {
      try {
        const snap = await getDoc(doc(db, 'orders', orderId));
        if (!snap.exists()) {
          setError('Order not found.');
          return;
        }
        const data = snap.data();
        const uid = user.uid || user.id;
        if (data.customerUid !== uid && !user.admin) {
          setError('Access denied.');
          return;
        }
        setOrder({ id: snap.id, ...data });
      } catch (err) {
        setError(err.message || 'Failed to load order');
      } finally {
        setLoading(false);
      }
    };
    fetchOrder();
  }, [user, orderId]);

  if (!user) {
    return (
      <div className="order-detail-page">
        <h1>Order Details</h1>
        <p>Please sign in to view this order.</p>
        <button onClick={openLogin}>Sign In</button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="order-detail-page">
        <h1>Order Details</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="order-detail-page">
        <h1>Order Details</h1>
        <p className="error">{error}</p>
        <button onClick={() => navigate('/orders')}>Back to Orders</button>
      </div>
    );
  }

  if (!order) return null;

  const uid = user.uid || user.id;
  const isOwner = order.customerUid === uid;
  const showCancel = isOwner && canCustomerCancel(order.status);

  const handleCancel = () => {
    if (cancelling) return;
    setConfirmCancelOpen(true);
  };

  const performCancel = async () => {
    setCancelling(true);
    setCancelError(null);
    try {
      // Loaded lazily so pages/tests that never cancel do not initialize
      // the Functions client.
      const { cancelOrder } = await import('../data/orderService');
      await cancelOrder({ orderId: order.id || orderId });
      setOrder((prev) => ({ ...prev, status: 'cancelled' }));
      setConfirmCancelOpen(false);
    } catch (err) {
      setCancelError(err?.message || 'Cancellation failed');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="order-detail-page">
      <h1>Order {order.orderId}</h1>

      <div className="order-info">
        <div><strong>Status:</strong> {statusLabel(order.status)} ({order.status})</div>
        <div><strong>Payment:</strong> {order.paymentMethod} — {order.paymentStatus}</div>
        <div><strong>Date:</strong> {order.createdAt?.toDate?.()?.toLocaleString() || '—'}</div>
        {order.cancellationReason && (
          <div><strong>Cancellation reason:</strong> {order.cancellationReason}</div>
        )}
      </div>

      {cancelError && <p className="error" role="alert">{cancelError}</p>}

      <ConfirmDialog
        open={confirmCancelOpen}
        title="Cancel this order?"
        message="This cannot be undone. The order will be marked cancelled."
        confirmLabel="Cancel order"
        danger
        busy={cancelling}
        onConfirm={performCancel}
        onCancel={() => setConfirmCancelOpen(false)}
      />

      {showCancel && (
        <button onClick={handleCancel} disabled={cancelling} className="cancel-order-btn">
          {cancelling ? 'Cancelling...' : 'Cancel Order'}
        </button>
      )}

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
        <div>
          Subtotal:{' '}
          {formatMoney(
            createMoney(
              Number.isSafeInteger(order.subtotalMinor)
                ? order.subtotalMinor
                : order.totalMinor
            )
          )}
        </div>
        <div>
          Delivery fee:{' '}
          {Number.isSafeInteger(order.deliveryFeeMinor)
            ? formatMoney(createMoney(order.deliveryFeeMinor))
            : 'Not recorded'}
        </div>
        <div><strong>Total:</strong> {formatMoney(createMoney(order.totalMinor))}</div>
      </div>

      <ReturnRequestSection order={order} user={user} />

      <h2>Delivery</h2>
      <div className="order-delivery">
        <div>{order.delivery?.recipientName}</div>
        <div>{order.delivery?.phone}</div>
        <div>{order.delivery?.address}</div>
        <div>{order.delivery?.city}, {order.delivery?.area}</div>
        {order.delivery?.instructions && <div>Instructions: {order.delivery.instructions}</div>}
      </div>

      <button onClick={() => navigate('/orders')}>Back to Orders</button>
    </div>
  );
};

export default OrderDetailPage;
