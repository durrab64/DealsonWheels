import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getFirestore, collection, query, orderBy, limit, getDocs, doc, getDoc } from 'firebase/firestore';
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
  const [returnCases, setReturnCases] = useState([]);
  const [refundsByCase, setRefundsByCase] = useState({});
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

        // Return cases (admin-readable) and their refund records.
        const caseSnap = await getDocs(
          query(
            collection(db, 'returnRequests'),
            orderBy('requestedAt', 'desc'),
            limit(ATTENTION_LIMIT)
          )
        );
        const cases = caseSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const refunds = {};
        await Promise.all(
          cases
            .filter((c) => c.status === 'resolved')
            .map(async (c) => {
              const refundSnap = await getDoc(
                doc(db, 'returnRequests', c.id, 'refunds', c.id)
              );
              if (refundSnap.exists()) refunds[c.id] = refundSnap.data();
            })
        );
        if (!cancelled) {
          setReturnCases(cases);
          setRefundsByCase(refunds);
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
      <div className="attention-page admin-page">
        <h1>Needs Attention</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="attention-page admin-page">
        <h1>Needs Attention</h1>
        <p>Please sign in.</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="attention-page admin-page">
        <h1>Needs Attention</h1>
        <p>Access denied. Admin privileges required.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="attention-page admin-page">
        <h1>Needs Attention</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="attention-page admin-page">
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
      kind: 'order',
      title: 'Orders awaiting review',
      items: awaitingReview,
      hint: 'Confirm or reject these orders.',
    },
    {
      key: 'failed',
      kind: 'order',
      title: 'Delivery failures requiring resolution',
      items: deliveryFailures,
      hint: 'Retry or cancel after contacting the customer.',
    },
    {
      key: 'cod',
      kind: 'order',
      title: 'Delivered orders awaiting COD collection',
      items: codPending,
      hint: 'Confirm cash collection before completing the order.',
    },
    {
      key: 'return-review',
      kind: 'case',
      title: 'Return requests awaiting review',
      items: returnCases.filter((c) => c.status === 'requested'),
      hint: 'Approve or reject on the returns page.',
    },
    {
      key: 'return-approved',
      kind: 'case',
      title: 'Approved returns awaiting receipt/inspection',
      items: returnCases.filter((c) => c.status === 'approved'),
      hint: 'Mark received when the goods arrive, then inspect.',
    },
    {
      key: 'return-inspected',
      kind: 'case',
      title: 'Inspected cases awaiting resolution',
      items: returnCases.filter((c) => c.status === 'inspected'),
      hint: 'Record the administrative outcome.',
    },
    {
      key: 'refund-pending',
      kind: 'case',
      title: 'Refunds pending payment recording',
      items: returnCases.filter(
        (c) =>
          c.status === 'resolved' &&
          c.resolution?.type === 'refund_due' &&
          (!refundsByCase[c.id] || refundsByCase[c.id].status === 'pending')
      ),
      hint: 'Record the manual payment as sent (administrator attestation).',
    },
    {
      key: 'refund-verify',
      kind: 'case',
      title: 'Refunds recorded as sent - awaiting receipt confirmation',
      items: returnCases.filter((c) => refundsByCase[c.id]?.status === 'paid'),
      hint: 'Confirm only after the customer confirms receipt. This is an administrator attestation, not bank verification.',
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

  const renderCase = (returnCase) => (
    <li key={returnCase.id}>
      <Link to="/admin/returns" className="notification-link">
        {returnCase.productName || returnCase.productId}
      </Link>
      {' - '}
      {returnCase.status}
      {returnCase.resolution?.type
        ? ` - ${returnCase.resolution.type.replace(/_/g, ' ')}`
        : ''}
    </li>
  );

  return (
    <div className="attention-page admin-page">
      <h1>Needs Attention</h1>
      <p className="notifications-note">
        Attention snapshot only: this page examines the latest {ATTENTION_LIMIT}
        orders and return requests, so older unresolved items may not appear
        here. It is not a complete outstanding-work report. Read-only - no
        actions are performed here.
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
              <ul className="attention-list">
                {section.items.map((item) =>
                  section.kind === 'case' ? renderCase(item) : renderOrder(item)
                )}
              </ul>
            )}
          </section>
        ))
      )}
    </div>
  );
};

export default AdminAttentionPage;
