import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getFirestore, collection, query, where, orderBy, getDocs } from 'firebase/firestore';
import { app } from '../firebase/config.js';
import { formatMoney, createMoney } from '../data/money';
import './OrderHistoryPage.css';

const db = getFirestore(app);

const OrderHistoryPage = () => {
  const { user, openLogin } = useAuth();
  const navigate = useNavigate();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    const fetchOrders = async () => {
      try {
        const uid = user.uid || user.id;
        const q = query(
          collection(db, 'orders'),
          where('customerUid', '==', uid),
          orderBy('createdAt', 'desc')
        );
        const snap = await getDocs(q);
        setOrders(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      } catch (err) {
        setError(err.message || 'Failed to load orders');
      } finally {
        setLoading(false);
      }
    };
    fetchOrders();
  }, [user]);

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
        <p className="error">{error}</p>
      </div>
    );
  }

  if (orders.length === 0) {
    return (
      <div className="order-history-page">
        <h1>Order History</h1>
        <p>You have no orders yet.</p>
        <button onClick={() => navigate('/')}>Start Shopping</button>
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
              <span className="order-status">{order.status}</span>
            </div>
            <div className="order-meta">
              <span>{order.createdAt?.toDate?.()?.toLocaleDateString() || '—'}</span>
              <span>{formatMoney(createMoney(order.totalMinor || 0))}</span>
            </div>
            <div className="order-payment">
              <span>COD — {order.paymentStatus}</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default OrderHistoryPage;
