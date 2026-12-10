import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getFirestore, doc, getDoc } from 'firebase/firestore';
import { app } from '../firebase/config.js';
import { formatMoney, createMoney } from '../data/money';
import './OrderDetailPage.css';

const db = getFirestore(app);

const OrderDetailPage = () => {
  const { orderId } = useParams();
  const { user, openLogin } = useAuth();
  const navigate = useNavigate();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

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

  return (
    <div className="order-detail-page">
      <h1>Order {order.orderId}</h1>

      <div className="order-info">
        <div><strong>Status:</strong> {order.status}</div>
        <div><strong>Payment:</strong> {order.paymentMethod} — {order.paymentStatus}</div>
        <div><strong>Date:</strong> {order.createdAt?.toDate?.()?.toLocaleString() || '—'}</div>
      </div>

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
