import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getFirestore, collection, query, orderBy, limit, getDocs } from 'firebase/firestore';
import { app } from '../firebase/config.js';
import { statusLabel } from '../data/orderStatus';
import './NotificationsPage.css';

const db = getFirestore(app);

const ATTENTION_LIMIT = 100;

/**
 * Read-only admin attention view (P3-CP7).
 *
 * Derived from orders the admin is already authorized to read. Categories:
 * awaiting review, delivery failures, delivered but COD not collected.
 * It never performs a write.
 */
const AdminAttentionPage = () => {
  const { user, isLoading } = useAuth();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const isAdmin = user?.admin === true || user?.token?.admin === true;

  useEffect(() => {
    if (!user || !isAdmin) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const snap = await getDocs(
          query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(ATTENTION_LIMIT))
        );
        if (!cancelled) {
          setOrders(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        }
      } catch (err) {
        if (!cancelled) setError(err.message || 'Failed to load orders');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [user, isAdmin]);

  if (isLoading) {
    return (
      <div className="attention-page">
        <h1>Needs Attention</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="attention-page">
        <h1>Needs Attention</h1>
        <p>Please sign in.</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="attention-page">
        <h1>Needs Attention</h1>
        <p>Access denied. Admin privileges required.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="attention-page">
        <h1>Needs Attention</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="attention-page">
        <h1>Needs Attention</h1>
        <p className="error">{error}</p>
      </div>
    );
  }

  const awaitingReview = orders.filter((o) => o.status === 'pending');
  const deliveryFailures = orders.filter((o) => o.status === 'delivery_failed');
  const codPending = orders.filter(
    (o) => o.status === 'delivered' && o.paymentStatus !== 'collected'
  );

  const sections = [
    {
      key: 'review',
      title: 'Orders awaiting review',
      items: awaitingReview,
      hint: 'Confirm or reject these orders.',
    },
    {
      key: 'failed',
      title: 'Delivery failures requiring resolution',
      items: deliveryFailures,
      hint: 'Retry or cancel after contacting the customer.',
    },
    {
      key: 'cod',
      title: 'Delivered orders awaiting COD collection',
      items: codPending,
      hint: 'Confirm cash collection before completing the order.',
    },
  ];

  const total = sections.reduce((sum, s) => sum + s.items.length, 0);

  const renderOrder = (order) => (
    <li key={order.id}>
      <Link to={`/admin/orders/${order.id}`} className="notification-link">
        {order.orderId}
      </Link>
      {' - '}
      {statusLabel(order.status)}
      {order.delivery?.city ? ` - ${order.delivery.city}` : ''}
      {order.deliveryFailureReason ? ` - ${order.deliveryFailureReason}` : ''}
    </li>
  );

  return (
    <div className="attention-page">
      <h1>Needs Attention</h1>
      <p className="notifications-note">
        Attention snapshot only: this page examines the latest {ATTENTION_LIMIT} orders,
        so older unresolved orders may not appear here. It is not a complete
        outstanding-orders report. Read-only - no actions are performed here.
      </p>

      {total === 0 ? (
        <p>Nothing needs attention right now.</p>
      ) : (
        sections.map((section) => (
          <section key={section.key} className="attention-section">
            <h2>{section.title} ({section.items.length})</h2>
            <p className="notifications-note">{section.hint}</p>
            {section.items.length === 0 ? (
              <p>None.</p>
            ) : (
              <ul className="attention-list">{section.items.map(renderOrder)}</ul>
            )}
          </section>
        ))
      )}
    </div>
  );
};

export default AdminAttentionPage;
