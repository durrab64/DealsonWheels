import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getFirestore, collection, query, orderBy, getDocs, where } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from '../firebase/config.js';
import { formatMoney, createMoney } from '../data/money';
import './AdminOrdersPage.css';

const db = getFirestore(app);
const functions = getFunctions(app, 'asia-south1');

const STATUSES = ['all', 'pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'];

const AdminOrdersPage = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [updating, setUpdating] = useState(null);

  const isAdmin = user?.admin === true || user?.token?.admin === true;

  useEffect(() => {
    if (!user || !isAdmin) {
      setLoading(false);
      return;
    }
    fetchOrders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isAdmin, statusFilter]);

  const fetchOrders = async () => {
    setLoading(true);
    setError(null);
    try {
      let q = query(collection(db, 'orders'), orderBy('createdAt', 'desc'));
      if (statusFilter !== 'all') {
        q = query(collection(db, 'orders'), where('status', '==', statusFilter), orderBy('createdAt', 'desc'));
      }
      const snap = await getDocs(q);
      setOrders(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    } catch (err) {
      setError(err.message || 'Failed to load orders');
    } finally {
      setLoading(false);
    }
  };

  const handleStatusUpdate = async (orderId, newStatus) => {
    setUpdating(orderId);
    try {
      const callable = httpsCallable(functions, 'updateOrderStatus');
      await callable({ orderId, newStatus });
      await fetchOrders();
    } catch (err) {
      setError(err?.message || 'Status update failed');
    } finally {
      setUpdating(null);
    }
  };

  if (!user) {
    return (
      <div className="admin-orders-page">
        <h1>Admin Orders</h1>
        <p>Please sign in.</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="admin-orders-page">
        <h1>Admin Orders</h1>
        <p>Access denied. Admin privileges required.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="admin-orders-page">
        <h1>Admin Orders</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="admin-orders-page">
        <h1>Admin Orders</h1>
        <p className="error">{error}</p>
        <button onClick={fetchOrders}>Retry</button>
      </div>
    );
  }

  return (
    <div className="admin-orders-page">
      <h1>Admin Orders</h1>

      <div className="filter-bar">
        <label htmlFor="status-filter">Filter by status:</label>
        <select
          id="status-filter"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>

      {orders.length === 0 ? (
        <p>No orders found.</p>
      ) : (
        <table className="orders-table">
          <thead>
            <tr>
              <th>Order ID</th>
              <th>Customer</th>
              <th>Status</th>
              <th>Payment</th>
              <th>Total</th>
              <th>Date</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((order) => (
              <tr key={order.id}>
                <td>
                  <button
                    className="link-btn"
                    onClick={() => navigate(`/admin/orders/${order.id}`)}
                  >
                    {order.orderId}
                  </button>
                </td>
                <td>{order.customerUid}</td>
                <td>
                  <span className={`status-badge status-${order.status}`}>
                    {order.status}
                  </span>
                </td>
                <td>
                  <span className={`payment-badge payment-${order.paymentStatus}`}>
                    {order.paymentStatus}
                  </span>
                </td>
                <td>{formatMoney(createMoney(order.totalMinor || 0))}</td>
                <td>{order.createdAt?.toDate?.()?.toLocaleDateString() || '—'}</td>
                <td>
                  <select
                    value={order.status}
                    onChange={(e) => handleStatusUpdate(order.id, e.target.value)}
                    disabled={updating === order.id}
                  >
                    {STATUSES.filter((s) => s !== 'all').map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};

export default AdminOrdersPage;
