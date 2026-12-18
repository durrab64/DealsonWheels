import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getFirestore, collection, query, where, orderBy, limit, getDocs } from 'firebase/firestore';
import { app } from '../firebase/config.js';
import { formatMoney, createMoney } from '../data/money';
import { statusLabel } from '../data/orderStatus';
import './AdminOrdersPage.css';

const db = getFirestore(app);

const LEDGER_LIMIT = 100;

const formatTimestamp = (value) =>
  value?.toDate?.()?.toLocaleString() || '—';

/**
 * Read-only COD payment ledger.
 *
 * Shows orders whose payment was collected, using only stored order fields.
 * It never writes, never confirms collection and never reconciles funds.
 */
const AdminPaymentsPage = () => {
  const { user, isLoading } = useAuth();
  const navigate = useNavigate();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const isAdmin = user?.admin === true || user?.token?.admin === true;

  useEffect(() => {
    if (!user || !isAdmin) {
      setLoading(false);
      return;
    }
    const fetchLedger = async () => {
      setLoading(true);
      setError(null);
      try {
        const snap = await getDocs(
          query(
            collection(db, 'orders'),
            where('paymentStatus', '==', 'collected'),
            orderBy('createdAt', 'desc'),
            limit(LEDGER_LIMIT)
          )
        );
        setOrders(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      } catch (err) {
        setError(err.message || 'Failed to load payment ledger');
      } finally {
        setLoading(false);
      }
    };
    fetchLedger();
  }, [user, isAdmin]);

  // Integer-paisa totals derived from trusted stored fields only.
  const summary = useMemo(() => {
    let collectedKnownMinor = 0;
    let recordedCount = 0;
    let missingAmountCount = 0;
    for (const order of orders) {
      if (Number.isSafeInteger(order.paymentCollectedAmountMinor)) {
        collectedKnownMinor += order.paymentCollectedAmountMinor;
        recordedCount += 1;
      } else {
        missingAmountCount += 1;
      }
    }
    return { collectedKnownMinor, recordedCount, missingAmountCount };
  }, [orders]);

  if (isLoading) {
    return (
      <div className="admin-orders-page admin-page">
        <h1>COD Payment Ledger</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="admin-orders-page admin-page">
        <h1>COD Payment Ledger</h1>
        <p>Please sign in.</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="admin-orders-page admin-page">
        <h1>COD Payment Ledger</h1>
        <p>Access denied. Admin privileges required.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="admin-orders-page admin-page">
        <h1>COD Payment Ledger</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="admin-orders-page admin-page">
        <h1>COD Payment Ledger</h1>
        <p className="error">{error}</p>
      </div>
    );
  }

  return (
    <div className="admin-orders-page admin-page">
      <button type="button" className="link-btn" onClick={() => navigate('/admin/orders')}>
        ← Back to Orders
      </button>
      <h1>COD Payment Ledger</h1>

      <p className="text-zinc-400 text-sm">
        Read-only view of collected COD payments (latest {LEDGER_LIMIT}).
        Uncollected orders appear in the Order Queue with payment status
        <strong> unpaid</strong>.
      </p>

      <div className="order-section" style={{ marginBottom: '1rem' }}>
        <strong>
          Recorded collected total (latest {LEDGER_LIMIT} displayed records):
        </strong>{' '}
        {formatMoney(createMoney(summary.collectedKnownMinor))}
        {' '}({summary.recordedCount} order{summary.recordedCount === 1 ? '' : 's'})
        <p className="text-zinc-400 text-sm">
          This is not lifetime revenue or a complete financial reconciliation.
        </p>
        {summary.missingAmountCount > 0 && (
          <p className="text-amber-400 text-sm">
            {summary.missingAmountCount} collected order
            {summary.missingAmountCount === 1 ? '' : 's'} have no recorded
            collected amount (historical data) and are excluded from the total.
          </p>
        )}
      </div>

      {orders.length === 0 ? (
        <p>No collected COD payments recorded.</p>
      ) : (
        <div className="table-scroll">
        <table className="orders-table">
          <thead>
            <tr>
              <th>Order</th>
              <th>Status</th>
              <th>Order total</th>
              <th>Collected amount</th>
              <th>Collected at</th>
              <th>Collected by</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((order) => (
              <tr key={order.id}>
                <td>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => navigate(`/admin/orders/${order.id}`)}
                  >
                    {order.orderId}
                  </button>
                </td>
                <td>{statusLabel(order.status)}</td>
                <td>{Number.isSafeInteger(order.totalMinor) ? formatMoney(createMoney(order.totalMinor)) : '—'}</td>
                <td>
                  {Number.isSafeInteger(order.paymentCollectedAmountMinor)
                    ? formatMoney(createMoney(order.paymentCollectedAmountMinor))
                    : <span className="text-amber-400">Not recorded</span>}
                </td>
                <td>{formatTimestamp(order.paymentCollectedAt)}</td>
                <td>{order.paymentCollectedBy || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </div>
  );
};

export default AdminPaymentsPage;
