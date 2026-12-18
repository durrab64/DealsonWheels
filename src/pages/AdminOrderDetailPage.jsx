import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getFirestore, doc, getDoc, collection, query, where, getDocs } from 'firebase/firestore';
import { app } from '../firebase/config.js';
import { formatMoney, createMoney } from '../data/money';
import { nextAdminStatuses, statusLabel, transitionRequiresReason } from '../data/orderStatus';
import { updateOrderStatus, confirmPaymentCollection } from '../data/orderService';
import ConfirmDialog from '../components/ConfirmDialog';
import './AdminOrderDetailPage.css';

const db = getFirestore(app);

const AdminOrderDetailPage = () => {
  const { orderId } = useParams();
  const { user, isLoading } = useAuth();
  const navigate = useNavigate();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionPending, setActionPending] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [actionSuccess, setActionSuccess] = useState(null);
  const [returnCases, setReturnCases] = useState([]);
  const [returnsError, setReturnsError] = useState(null);
  const [newStatus, setNewStatus] = useState('');
  const [reason, setReason] = useState('');
  const [confirmPaymentOpen, setConfirmPaymentOpen] = useState(false);

  const isAdmin = user?.admin === true || user?.token?.admin === true;

  useEffect(() => {
    if (!user || !isAdmin) {
      setLoading(false);
      return;
    }
    fetchOrder();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isAdmin, orderId]);

  // Read-only return-case summary for this order (admin only; rules enforce).
  useEffect(() => {
    if (!order || !isAdmin) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDocs(
          query(collection(db, 'returnRequests'), where('orderId', '==', order.id))
        );
        if (!cancelled) {
          setReturnCases(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        }
      } catch (err) {
        if (!cancelled) setReturnsError(err.message || 'Failed to load return cases');
      }
    })();
    return () => { cancelled = true; };
  }, [order, isAdmin]);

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

  const handleStatusUpdate = async () => {
    if (actionPending) return;
    if (!newStatus) {
      setActionError('Choose a status first.');
      return;
    }
    setActionPending(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      await updateOrderStatus({ orderId, newStatus, reason });
      setActionSuccess(`Status updated to ${statusLabel(newStatus)}`);
      setNewStatus('');
      setReason('');
      await fetchOrder();
    } catch (err) {
      setActionError(err?.message || 'Status update failed');
    } finally {
      setActionPending(false);
    }
  };

  const handleConfirmPayment = () => {
    if (actionPending) return;
    setConfirmPaymentOpen(true);
  };

  const performConfirmPayment = async () => {
    setActionPending(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      await confirmPaymentCollection({ orderId, amountMinor: order.totalMinor });
      setActionSuccess('Payment collection confirmed');
      setConfirmPaymentOpen(false);
      await fetchOrder();
    } catch (err) {
      setActionError(err?.message || 'Payment confirmation failed');
    } finally {
      setActionPending(false);
    }
  };

  if (isLoading) {
    return (
      <div className="admin-order-detail-page admin-page">
        <h1>Order Details</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="admin-order-detail-page admin-page">
        <h1>Order Details</h1>
        <p>Please sign in.</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="admin-order-detail-page admin-page">
        <h1>Order Details</h1>
        <p>Access denied. Admin privileges required.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="admin-order-detail-page admin-page">
        <h1>Order Details</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="admin-order-detail-page admin-page">
        <h1>Order Details</h1>
        <p className="error">{error}</p>
        <button onClick={() => navigate('/admin/orders')}>Back to Orders</button>
      </div>
    );
  }

  if (!order) return null;

  const availableStatuses = nextAdminStatuses(order.status);
  const reasonRequired =
    newStatus && transitionRequiresReason(order.status, newStatus);

  // Only render an event when its stored evidence exists. Absence is never
  // presented as an event.
  const operationalEvents = [
    order.shippedAt && { label: 'Dispatched', at: order.shippedAt },
    order.outForDeliveryAt && { label: 'Out for delivery', at: order.outForDeliveryAt },
    order.deliveredAt && { label: 'Delivered', at: order.deliveredAt },
    order.completedAt && { label: 'Completed', at: order.completedAt },
    order.cancelledAt && {
      label: 'Cancelled',
      at: order.cancelledAt,
      reason: order.cancellationReason,
    },
    order.rejectedAt && {
      label: 'Rejected',
      at: order.rejectedAt,
      reason: order.rejectionReason,
    },
    order.deliveryFailedAt && {
      label: 'Delivery failed',
      at: order.deliveryFailedAt,
      reason: order.deliveryFailureReason,
    },
  ].filter(Boolean);

  return (
    <div className="admin-order-detail-page admin-page">
      <button onClick={() => navigate('/admin/orders')}>← Back to Orders</button>
      <h1>Order {order.orderId}</h1>

      {actionError && <div className="action-error" role="alert">{actionError}</div>}
      {actionSuccess && <div className="action-success" role="status">{actionSuccess}</div>}

      <ConfirmDialog
        open={confirmPaymentOpen}
        title="Confirm COD collection"
        message={`Record ${formatMoney(createMoney(order.totalMinor))} as collected? This is an administrator attestation, not bank verification.`}
        confirmLabel="Confirm collection"
        busy={actionPending}
        onConfirm={performConfirmPayment}
        onCancel={() => setConfirmPaymentOpen(false)}
      />

      <div className="order-section">
        <h2>Status</h2>
        <p>Current: <strong>{statusLabel(order.status)}</strong> ({order.status})</p>
        <p>Payment: <strong>{order.paymentStatus}</strong>
          {Number.isSafeInteger(order.paymentCollectedAmountMinor) &&
            ` (${formatMoney(createMoney(order.paymentCollectedAmountMinor))})`}
        </p>

        {availableStatuses.length === 0 ? (
          <p className="text-zinc-400">No further status changes available.</p>
        ) : (
          <div className="status-actions flex flex-col gap-2">
            <label htmlFor="new-status">Update status:</label>
            <select
              id="new-status"
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value)}
              disabled={actionPending}
            >
              <option value="">Select a status...</option>
              {availableStatuses.map((s) => (
                <option key={s} value={s}>{statusLabel(s)}</option>
              ))}
            </select>
            {reasonRequired && (
              <>
                <label htmlFor="status-reason">Reason (required):</label>
                <textarea
                  id="status-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  disabled={actionPending}
                  rows={2}
                />
              </>
            )}
            <button onClick={handleStatusUpdate} disabled={actionPending}>
              {actionPending ? 'Updating...' : 'Update Status'}
            </button>
          </div>
        )}

        {order.paymentStatus !== 'collected' && (
          order.status === 'delivered' ? (
            <button
              onClick={handleConfirmPayment}
              disabled={actionPending}
              className="confirm-payment-btn"
            >
              {actionPending ? 'Processing...' : 'Confirm COD Collection'}
            </button>
          ) : (
            <p className="text-zinc-400 text-sm">
              COD collection can be confirmed after delivery.
            </p>
          )
        )}
      </div>

      <div className="order-section">
        <h2>Payment Record</h2>
        <p>Status: <strong>{order.paymentStatus}</strong></p>
        {Number.isSafeInteger(order.paymentCollectedAmountMinor) ? (
          <p>Collected: {formatMoney(createMoney(order.paymentCollectedAmountMinor))}</p>
        ) : order.paymentStatus === 'collected' ? (
          <p className="text-amber-400">
            Collected amount not recorded (historical order).
          </p>
        ) : (
          <p>No payment collected yet.</p>
        )}
        <p>Collected at: {order.paymentCollectedAt?.toDate?.()?.toLocaleString() || '—'}</p>
        <p>Collected by: {order.paymentCollectedBy || '—'}</p>
      </div>

      <div className="order-section">
        <h2>Return Requests</h2>
        <p>
          <Link to="/admin/returns" className="link-btn">
            Open returns workflow
          </Link>
        </p>
        {returnsError && <p className="error" role="alert">{returnsError}</p>}
        {returnCases.length === 0 ? (
          <p>No return requests for this order.</p>
        ) : (
          <div className="table-scroll">
            <table className="orders-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Requested</th>
                  <th>Inspected</th>
                  <th>Status</th>
                  <th>Outcome</th>
                </tr>
              </thead>
              <tbody>
                {returnCases.map((returnCase) => (
                  <tr key={returnCase.id}>
                    <td>{returnCase.productName}</td>
                    <td>{returnCase.quantity}</td>
                    <td>{returnCase.inspection?.quantityReceived ?? '—'}</td>
                    <td>{returnCase.status}</td>
                    <td>{returnCase.resolution?.type || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="order-section">
        <h2>Operational Timeline</h2>
        {operationalEvents.length === 0 ? (
          <p className="text-zinc-400">No operational events recorded.</p>
        ) : (
          <ul className="status-history">
            {operationalEvents.map((event) => (
              <li key={event.label}>
                {event.label}:{' '}
                {event.at?.toDate?.()?.toLocaleString() || 'timestamp unavailable'}
                {event.reason ? ` (${event.reason})` : ''}
              </li>
            ))}
          </ul>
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
        {order.deliveryFailureReason && (
          <p className="error">Last failure: {order.deliveryFailureReason}</p>
        )}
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
      </div>

      <div className="order-section">
        <h2>Status History</h2>
        <ul className="status-history">
          {order.statusHistory?.map((h, idx) => (
            <li key={idx}>
              {h.fromStatus ? `${h.fromStatus} → ` : ''}{h.status}
              {' — '}{h.at?.toDate?.()?.toLocaleString() || '—'}
              {' (by '}{h.by}{h.actorRole ? `, ${h.actorRole}` : ''}{')'}
              {h.reason ? `: ${h.reason}` : ''}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};

export default AdminOrderDetailPage;
