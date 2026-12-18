import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getFirestore, collection, query, orderBy, getDocs, where, limit, startAfter } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { app } from '../firebase/config.js';
import { functions } from '../firebase/functions.js';
import { formatMoney, createMoney } from '../data/money';
import { ORDER_STATUSES, nextAdminStatuses, statusLabel, transitionRequiresReason } from '../data/orderStatus';
import useDialogA11y from '../hooks/useDialogA11y';
import './AdminOrdersPage.css';

const db = getFirestore(app);

const STATUSES = ['all', ...ORDER_STATUSES];

// Cursor-based page size. One extra document is fetched to detect `hasMore`
// without loading the whole collection.
const ADMIN_ORDER_PAGE_SIZE = 20;

const AdminOrdersPage = () => {
  const { user, isLoading } = useAuth();
  const navigate = useNavigate();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [updating, setUpdating] = useState(null);
  // pageCursors[i] is the startAfter cursor for page i+1; null = first page.
  const [pageCursors, setPageCursors] = useState([null]);
  const [lastDoc, setLastDoc] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  // Reason-required transition dialog (DR-01 / P3-CP12.1).
  const [reasonDialog, setReasonDialog] = useState(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState(null);
  const reasonInputRef = useRef(null);

  const closeReasonDialog = () => {
    setReasonDialog(null);
    setReason('');
    setReasonError(null);
  };

  const reasonDialogRef = useDialogA11y(
    Boolean(reasonDialog),
    () => {
      if (updating === null) closeReasonDialog();
    },
    { initialFocusRef: reasonInputRef }
  );

  const isAdmin = user?.admin === true || user?.token?.admin === true;

  useEffect(() => {
    if (!user || !isAdmin) {
      setLoading(false);
      return;
    }
    // Reset pagination whenever the filter (or identity) changes.
    setPageCursors([null]);
    loadPage(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isAdmin, statusFilter]);

  const loadPage = async (cursor) => {
    setLoading(true);
    setError(null);
    try {
      const constraints = [];
      if (statusFilter !== 'all') {
        constraints.push(where('status', '==', statusFilter));
      }
      constraints.push(orderBy('createdAt', 'desc'));
      if (cursor) constraints.push(startAfter(cursor));
      constraints.push(limit(ADMIN_ORDER_PAGE_SIZE + 1));

      const snap = await getDocs(query(collection(db, 'orders'), ...constraints));
      const pageDocs = snap.docs.slice(0, ADMIN_ORDER_PAGE_SIZE);
      setOrders(pageDocs.map((d) => ({ id: d.id, ...d.data() })));
      setLastDoc(pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null);
      setHasMore(snap.docs.length > ADMIN_ORDER_PAGE_SIZE);
    } catch (err) {
      setError(err.message || 'Failed to load orders');
    } finally {
      setLoading(false);
    }
  };

  const currentCursor = pageCursors[pageCursors.length - 1];
  const currentPage = pageCursors.length;

  const handleNext = () => {
    if (!hasMore || !lastDoc) return;
    setPageCursors((prev) => [...prev, lastDoc]);
    loadPage(lastDoc);
  };

  const handlePrevious = () => {
    if (pageCursors.length <= 1) return;
    const nextCursors = pageCursors.slice(0, -1);
    setPageCursors(nextCursors);
    loadPage(nextCursors[nextCursors.length - 1]);
  };

  const handleStatusUpdate = async (orderId, newStatus, reasonText = '') => {
    if (updating) return; // duplicate submission guard
    setUpdating(orderId);
    try {
      const callable = httpsCallable(functions, 'updateOrderStatus');
      await callable(
        reasonText ? { orderId, newStatus, reason: reasonText } : { orderId, newStatus }
      );
      closeReasonDialog();
      await loadPage(currentCursor);
    } catch (err) {
      // Backend rejections stay visible to the admin.
      setError(err?.message || 'Status update failed');
    } finally {
      setUpdating(null);
    }
  };

  const requestStatusUpdate = (order, newStatus) => {
    if (transitionRequiresReason(order.status, newStatus)) {
      setReason('');
      setReasonError(null);
      setReasonDialog({
        orderId: order.id,
        orderRef: order.orderId,
        fromStatus: order.status,
        newStatus,
      });
      return;
    }
    handleStatusUpdate(order.id, newStatus);
  };

  const confirmReasonTransition = () => {
    const trimmed = reason.trim();
    if (!trimmed) {
      setReasonError('A reason is required for this status change.');
      return;
    }
    handleStatusUpdate(reasonDialog.orderId, reasonDialog.newStatus, trimmed);
  };

  // Wait for Firebase Auth to resolve before deciding admin access; a
  // persisted user does not carry custom claims yet.
  if (isLoading) {
    return (
      <div className="admin-orders-page admin-page">
        <h1>Admin Orders</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="admin-orders-page admin-page">
        <h1>Admin Orders</h1>
        <p>Please sign in.</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="admin-orders-page admin-page">
        <h1>Admin Orders</h1>
        <p>Access denied. Admin privileges required.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="admin-orders-page admin-page">
        <h1>Admin Orders</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="admin-orders-page admin-page">
        <h1>Admin Orders</h1>
        <p className="error">{error}</p>
        <button onClick={() => loadPage(currentCursor)}>Retry</button>
      </div>
    );
  }

  return (
    <div className="admin-orders-page admin-page">
      <h1>Admin Orders</h1>

      <p>
        <button
          type="button"
          className="link-btn"
          onClick={() => navigate('/admin/payments')}
        >
          View COD payment ledger
        </button>
        {' | '}
        <button
          type="button"
          className="link-btn"
          onClick={() => navigate('/admin/attention')}
        >
          View items needing attention
        </button>
        {' | '}
        <button
          type="button"
          className="link-btn"
          onClick={() => navigate('/admin/overview')}
        >
          View order overview
        </button>
        {' | '}
        <button
          type="button"
          className="link-btn"
          onClick={() => navigate('/admin/delivery')}
        >
          Delivery settings
        </button>
        {' | '}
        <button
          type="button"
          className="link-btn"
          onClick={() => navigate('/admin/returns')}
        >
          Return requests
        </button>
      </p>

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
        <div className="table-scroll">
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
                    {statusLabel(order.status)}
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
                  {nextAdminStatuses(order.status).length === 0 ? (
                    <span className="text-zinc-500">No actions</span>
                  ) : (
                    <select
                      value=""
                      aria-label={`Update status for ${order.orderId}`}
                      onChange={(e) => {
                        if (e.target.value) requestStatusUpdate(order, e.target.value);
                      }}
                      disabled={updating === order.id}
                    >
                      <option value="">Update...</option>
                      {nextAdminStatuses(order.status).map((s) => (
                        <option key={s} value={s}>{statusLabel(s)}</option>
                      ))}
                    </select>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}

      <nav className="orders-pagination" aria-label="Order pages">
        <button
          type="button"
          onClick={handlePrevious}
          disabled={pageCursors.length <= 1 || loading || updating !== null}
        >
          Previous
        </button>
        <span aria-live="polite">Page {currentPage}</span>
        <button
          type="button"
          onClick={handleNext}
          disabled={!hasMore || loading || updating !== null}
        >
          Next
        </button>
        {updating !== null && (
          <span className="text-zinc-400 text-sm" role="status">
            Updating order - pagination paused.
          </span>
        )}
      </nav>

      {reasonDialog && (
        <div className="reason-dialog-backdrop">
          <div
            className="reason-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reason-dialog-title"
            ref={reasonDialogRef}
          >
            <h2 id="reason-dialog-title">Reason required</h2>
            <p className="text-zinc-400 text-sm">
              A reason is required to change {reasonDialog.orderRef} to
              {' '}{statusLabel(reasonDialog.newStatus)}.
            </p>
            <label htmlFor="transition-reason">Reason</label>
            <textarea
              id="transition-reason"
              ref={reasonInputRef}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setReasonError(null);
              }}
              rows={3}
              maxLength={500}
              disabled={updating !== null}
            />
            {reasonError && (
              <p className="error" role="alert">{reasonError}</p>
            )}
            <div className="form-actions">
              <button
                type="button"
                onClick={confirmReasonTransition}
                disabled={updating !== null}
              >
                {updating !== null ? 'Updating...' : 'Confirm'}
              </button>
              <button
                type="button"
                onClick={closeReasonDialog}
                disabled={updating !== null}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminOrdersPage;
