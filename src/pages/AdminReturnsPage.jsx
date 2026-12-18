import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getFirestore, collection, query, orderBy, limit, startAfter, getDocs } from 'firebase/firestore';
import { app } from '../firebase/config.js';
import { REASON_LABELS, REFUND_STATUS_LABELS, formatRefundAmount } from '../data/returns';
import useDialogA11y from '../hooks/useDialogA11y';
import './AdminOrdersPage.css';

const db = getFirestore(app);

const RETURN_PAGE_SIZE = 20;

const STATUS_LABELS = {
  requested: 'Requested',
  approved: 'Approved',
  rejected: 'Rejected',
  received: 'Received',
  inspected: 'Inspected',
  resolved: 'Resolved (administrative)',
};

// A resolved case is NOT financially complete: no refund has been paid and
// no replacement has been fulfilled.
const OUTCOME_LABELS = {
  refund_due: 'Refund due - not paid',
  replacement_pending: 'Replacement pending - not fulfilled',
  no_action: 'No action',
};

/**
 * Admin return-case workflow (P3-CP5.3).
 *
 * Approve/reject, receive, inspect and resolve. It does NOT pay refunds or
 * fulfil replacements: resolution only records what is due or pending.
 */
const AdminReturnsPage = () => {
  const { user, isLoading } = useAuth();
  const [cases, setCases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [resolving, setResolving] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [dialogReason, setDialogReason] = useState('');
  const [dialogError, setDialogError] = useState(null);
  const dialogInputRef = useRef(null);
  const dialogRef = useDialogA11y(
    Boolean(dialog),
    () => closeDialog(),
    { initialFocusRef: dialogInputRef }
  );
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [lastDoc, setLastDoc] = useState(null);
  const cursorsRef = useRef([null]);
  const currentCursorRef = useRef(null);
  const [inspectFor, setInspectFor] = useState(null);
  const [inspectForm, setInspectForm] = useState({
    quantityReceived: '1', condition: '', resellable: false, notes: '',
  });
  const [resolveFor, setResolveFor] = useState(null);
  const [resolveForm, setResolveForm] = useState({ type: 'refund_due', notes: '' });
  const [refundFor, setRefundFor] = useState(null);
  const [refundData, setRefundData] = useState(null);
  const [refundLoading, setRefundLoading] = useState(false);
  const [refundForm, setRefundForm] = useState({ reason: '', method: 'bank_transfer', reference: '' });

  const isAdmin = user?.admin === true || user?.token?.admin === true;
  const adminUid = user?.uid || user?.id;

  const loadPage = async (cursor) => {
    setLoading(true);
    setError(null);
    try {
      const constraints = [orderBy('requestedAt', 'desc')];
      if (cursor) constraints.push(startAfter(cursor));
      constraints.push(limit(RETURN_PAGE_SIZE + 1));
      const snap = await getDocs(query(collection(db, 'returnRequests'), ...constraints));
      const pageDocs = snap.docs.slice(0, RETURN_PAGE_SIZE);
      setCases(pageDocs.map((d) => ({ id: d.id, ...d.data() })));
      setLastDoc(pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null);
      setHasMore(snap.docs.length > RETURN_PAGE_SIZE);
    } catch (err) {
      setError(err.message || 'Failed to load return requests');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!user || !isAdmin) {
      setLoading(false);
      return;
    }
    cursorsRef.current = [null];
    currentCursorRef.current = null;
    setPage(1);
    loadPage(null);
  }, [user, isAdmin]);

  const goNext = () => {
    if (!hasMore || !lastDoc || loading) return;
    cursorsRef.current.push(lastDoc);
    currentCursorRef.current = lastDoc;
    setPage((p) => p + 1);
    loadPage(lastDoc);
  };

  const goPrevious = () => {
    if (cursorsRef.current.length <= 1 || loading) return;
    cursorsRef.current.pop();
    const cursor = cursorsRef.current[cursorsRef.current.length - 1];
    currentCursorRef.current = cursor;
    setPage((p) => Math.max(1, p - 1));
    loadPage(cursor);
  };

  const run = async (caseId, fn) => {
    if (resolving) return;
    setResolving(caseId);
    setError(null);
    try {
      await fn();
      await loadPage(currentCursorRef.current);
    } catch (err) {
      setError(err?.message || 'Action failed');
    } finally {
      setResolving(null);
    }
  };

  // In-app accessible dialog replaces window.prompt/confirm (DR-09).
  const openDialog = ({ title, message, requireReason = false, confirmLabel = 'Confirm', onConfirm }) => {
    if (resolving) return;
    setDialog({ title, message, requireReason, confirmLabel, onConfirm });
    setDialogReason('');
    setDialogError(null);
  };

  const closeDialog = () => {
    if (resolving) return;
    setDialog(null);
    setDialogReason('');
    setDialogError(null);
  };

  const confirmDialog = () => {
    if (!dialog || resolving) return;
    const reason = dialogReason.trim();
    if (dialog.requireReason && !reason) {
      setDialogError('A reason is required.');
      return;
    }
    const { onConfirm } = dialog;
    setDialog(null);
    setDialogReason('');
    setDialogError(null);
    onConfirm(reason);
  };

  const handleDecision = (c, status) => {
    if (status === 'rejected') {
      openDialog({
        title: 'Reject return request',
        message: `Reject the return request for ${c.productName}? The reason is recorded in the audit history.`,
        requireReason: true,
        confirmLabel: 'Reject',
        onConfirm: (reason) =>
          run(c.id, async () => {
            const { resolveReturnRequest } = await import('../data/returns');
            await resolveReturnRequest({ caseId: c.id, status, adminUid, reason });
          }),
      });
      return;
    }
    openDialog({
      title: 'Approve return request',
      message: `Approve the return request for ${c.productName}?`,
      confirmLabel: 'Approve',
      onConfirm: () =>
        run(c.id, async () => {
          const { resolveReturnRequest } = await import('../data/returns');
          await resolveReturnRequest({ caseId: c.id, status, adminUid, reason: '' });
        }),
    });
  };

  const handleReceive = (c) => {
    openDialog({
      title: 'Mark goods received',
      message: `Confirm the returned ${c.productName} physically arrived?`,
      confirmLabel: 'Mark received',
      onConfirm: () =>
        run(c.id, async () => {
          const { receiveReturnRequest } = await import('../data/returns');
          await receiveReturnRequest({ caseId: c.id, adminUid });
        }),
    });
  };

  const handleInspect = (c) => {
    run(c.id, async () => {
      const { inspectReturnRequest } = await import('../data/returns');
      await inspectReturnRequest({
        caseId: c.id,
        adminUid,
        quantityReceived: Number(inspectForm.quantityReceived),
        condition: inspectForm.condition,
        resellable: inspectForm.resellable,
        notes: inspectForm.notes,
      });
      setInspectFor(null);
    });
  };

  const handleResolve = (c) => {
    openDialog({
      title: 'Resolve return case',
      message: 'The outcome is recorded only - no refund is paid and no replacement is shipped.',
      requireReason: true,
      confirmLabel: 'Resolve',
      onConfirm: (reason) =>
        run(c.id, async () => {
          const { resolveReturnCase } = await import('../data/returns');
          await resolveReturnCase({
            caseId: c.id,
            adminUid,
            resolutionType: resolveForm.type,
            notes: resolveForm.notes,
            reason,
          });
          setResolveFor(null);
        }),
    });
  };

  const openRefund = async (c) => {
    if (refundFor === c.id) {
      setRefundFor(null);
      setRefundData(null);
      return;
    }
    setRefundFor(c.id);
    setRefundData(null);
    setRefundForm({ reason: '', method: 'bank_transfer', reference: '' });
    setRefundLoading(true);
    setError(null);
    try {
      const { loadRefundForCase } = await import('../data/returns');
      setRefundData(await loadRefundForCase(c.id));
    } catch (err) {
      setError(err.message || 'Failed to load refund');
    } finally {
      setRefundLoading(false);
    }
  };

  const runRefundAction = async (caseId, action) => {
    if (resolving) return;
    setResolving(caseId);
    setError(null);
    try {
      const {
        createRefundRecord,
        markRefundPaid,
        markRefundVerified,
        markRefundFailed,
      } = await import('../data/returns');
      if (action === 'create') {
        await createRefundRecord({ caseId, adminUid, reason: refundForm.reason });
      } else if (action === 'paid') {
        await markRefundPaid({
          caseId,
          adminUid,
          method: refundForm.method,
          referenceMasked: refundForm.reference,
          reason: refundForm.reason,
        });
      } else if (action === 'verified') {
        await markRefundVerified({ caseId, adminUid, reason: refundForm.reason });
      } else if (action === 'failed') {
        await markRefundFailed({ caseId, adminUid, reason: refundForm.reason });
      }
      const { loadRefundForCase } = await import('../data/returns');
      setRefundData(await loadRefundForCase(caseId));
      setRefundForm({ reason: '', method: 'bank_transfer', reference: '' });
      await loadPage(currentCursorRef.current);
    } catch (err) {
      setError(err?.message || 'Refund action failed');
    } finally {
      setResolving(null);
    }
  };

  const renderRefundPanel = (c) => (
    <div className="return-inline-form" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
      {refundLoading ? (
        <span>Loading refund...</span>
      ) : refundData ? (
        <>
          <p className="text-amber-400">
            {REFUND_STATUS_LABELS[refundData.status] || refundData.status}
          </p>
          <p className="text-zinc-400 text-sm">
            Approved: {formatRefundAmount(refundData.approvedAmountMinor)} ·
            Delivery fee refund: {formatRefundAmount(refundData.deliveryFeeRefundMinor)}
            {refundData.referenceMasked ? ` · Ref: ${refundData.referenceMasked}` : ''}
          </p>
        </>
      ) : (
        <p className="text-zinc-400 text-sm">
          No refund record yet. Creating one records an approved amount - it does not send money.
        </p>
      )}

      {(!refundData || ['pending', 'paid'].includes(refundData.status)) && (
        <>
          <label>Reason
            <input
              value={refundForm.reason}
              onChange={(e) => setRefundForm({ ...refundForm, reason: e.target.value })}
            />
          </label>

          {refundData?.status === 'pending' && (
            <>
              <label>Method
                <select
                  value={refundForm.method}
                  onChange={(e) => setRefundForm({ ...refundForm, method: e.target.value })}
                >
                  <option value="bank_transfer">Bank transfer</option>
                  <option value="mobile_wallet">Mobile wallet</option>
                </select>
              </label>
              <label>Masked reference
                <input
                  value={refundForm.reference}
                  maxLength={40}
                  placeholder="e.g. ****1234"
                  onChange={(e) => setRefundForm({ ...refundForm, reference: e.target.value })}
                />
              </label>
            </>
          )}

          <div className="flex flex-wrap gap-2">
            {!refundData && (
              <button type="button" onClick={() => runRefundAction(c.id, 'create')}>
                Create refund record
              </button>
            )}
            {refundData?.status === 'pending' && (
              <button type="button" onClick={() => runRefundAction(c.id, 'paid')}>
                Record payment sent
              </button>
            )}
            {refundData?.status === 'paid' && (
              <button type="button" onClick={() => runRefundAction(c.id, 'verified')}>
                Confirm customer receipt
              </button>
            )}
            {['pending', 'paid'].includes(refundData?.status) && (
              <button type="button" onClick={() => runRefundAction(c.id, 'failed')}>
                Mark failed
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );

  const handleRejectInspected = (c) => {
    openDialog({
      title: 'Reject after inspection',
      message: `Reject the return case for ${c.productName}? The item is not accepted back.`,
      requireReason: true,
      confirmLabel: 'Reject',
      onConfirm: (reason) =>
        run(c.id, async () => {
          const { resolveReturnRequest } = await import('../data/returns');
          await resolveReturnRequest({ caseId: c.id, status: 'rejected', adminUid, reason });
        }),
    });
  };

  if (isLoading) {
    return (
      <div className="admin-orders-page admin-page">
        <h1>Return Requests</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="admin-orders-page admin-page">
        <h1>Return Requests</h1>
        <p>Please sign in.</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="admin-orders-page admin-page">
        <h1>Return Requests</h1>
        <p>Access denied. Admin privileges required.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="admin-orders-page admin-page">
        <h1>Return Requests</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="admin-orders-page admin-page">
        <h1>Return Requests</h1>
        <p className="error" role="alert">{error}</p>
        <button type="button" onClick={() => loadPage(currentCursorRef.current)}>Retry</button>
      </div>
    );
  }

  const renderActions = (c) => {
    if (resolving === c.id) return <span>Working...</span>;
    if (c.status === 'requested') {
      return (
        <>
          <button type="button" onClick={() => handleDecision(c, 'approved')}>Approve</button>
          <button type="button" onClick={() => handleDecision(c, 'rejected')}>Reject</button>
        </>
      );
    }
    if (c.status === 'approved') {
      return <button type="button" onClick={() => handleReceive(c)}>Mark received</button>;
    }
    if (c.status === 'received') {
      return (
        <button
          type="button"
          onClick={() => {
            setInspectFor(inspectFor === c.id ? null : c.id);
            setInspectForm({ quantityReceived: String(c.quantity), condition: '', resellable: false, notes: '' });
          }}
        >
          Inspect
        </button>
      );
    }
    if (c.status === 'inspected') {
      return (
        <>
          <button
            type="button"
            onClick={() => {
              setResolveFor(resolveFor === c.id ? null : c.id);
              setResolveForm({ type: 'refund_due', notes: '' });
            }}
          >
            Resolve
          </button>
          <button type="button" onClick={() => handleRejectInspected(c)}>Reject</button>
        </>
      );
    }
    if (c.status === 'resolved') {
      return (
        <>
          <span className="text-amber-400">
            {OUTCOME_LABELS[c.resolution?.type] || 'Resolved - outcome not recorded'}
          </span>
          {c.resolution?.type === 'refund_due' && (
            <button type="button" onClick={() => openRefund(c)}>
              {refundFor === c.id ? 'Close refund' : 'Refund'}
            </button>
          )}
        </>
      );
    }
    return <span className="text-zinc-500">No actions</span>;
  };

  return (
    <div className="admin-orders-page admin-page">
      <h1>Return Requests</h1>
      <p className="overview-note">
        Newest-first requests, {RETURN_PAGE_SIZE} per page. A resolved case is administratively recorded only -
        it does not mean a refund was paid or a replacement was fulfilled. Restocking is not
        implemented.
      </p>

      {cases.length === 0 ? (
        <p>No return requests found.</p>
      ) : (
        <div className="table-scroll">
          <table className="orders-table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Item</th>
                <th>Qty</th>
                <th>Reason</th>
                <th>Preference</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {cases.map((c) => (
                <React.Fragment key={c.id}>
                  <tr>
                    <td>
                      <Link to={`/admin/orders/${c.orderId}`} className="link-btn">
                        {c.orderId}
                      </Link>
                    </td>
                    <td>{c.productName}</td>
                    <td>{c.quantity}</td>
                    <td>{REASON_LABELS[c.reason] || c.reason}</td>
                    <td>
                      {c.resolutionPreference === 'replacement'
                        ? 'Replacement (pending review)'
                        : 'Refund'}
                    </td>
                    <td>{STATUS_LABELS[c.status] || c.status}</td>
                    <td>{renderActions(c)}</td>
                  </tr>

                  {(c.status === 'inspected' || c.status === 'resolved') && c.inspection && (
                    <tr>
                      <td colSpan={7} className="text-zinc-400 text-sm">
                        Inspection: {c.inspection.quantityReceived} received, condition
                        {' '}"{c.inspection.condition}", resellable:
                        {' '}{c.inspection.resellable ? 'yes' : 'no'}
                        {c.inspection.notes ? ` - ${c.inspection.notes}` : ''}
                        {c.resolution ? ` | Resolution: ${c.resolution.type}` : ''}
                      </td>
                    </tr>
                  )}

                  {refundFor === c.id && (
                    <tr>
                      <td colSpan={7}>{renderRefundPanel(c)}</td>
                    </tr>
                  )}

                  {inspectFor === c.id && (
                    <tr>
                      <td colSpan={7}>
                        <div className="return-inline-form">
                          <label>Quantity received
                            <input
                              type="number"
                              min="1"
                              max={c.quantity}
                              value={inspectForm.quantityReceived}
                              onChange={(e) => setInspectForm({ ...inspectForm, quantityReceived: e.target.value })}
                            />
                          </label>
                          <label>Condition
                            <input
                              value={inspectForm.condition}
                              onChange={(e) => setInspectForm({ ...inspectForm, condition: e.target.value })}
                            />
                          </label>
                          <label>
                            <input
                              type="checkbox"
                              checked={inspectForm.resellable}
                              onChange={(e) => setInspectForm({ ...inspectForm, resellable: e.target.checked })}
                            />
                            Resellable
                          </label>
                          <label>Notes
                            <input
                              value={inspectForm.notes}
                              onChange={(e) => setInspectForm({ ...inspectForm, notes: e.target.value })}
                            />
                          </label>
                          <button type="button" onClick={() => handleInspect(c)}>Save inspection</button>
                        </div>
                      </td>
                    </tr>
                  )}

                  {resolveFor === c.id && (
                    <tr>
                      <td colSpan={7}>
                        <div className="return-inline-form">
                          <label>Outcome
                            <select
                              value={resolveForm.type}
                              onChange={(e) => setResolveForm({ ...resolveForm, type: e.target.value })}
                            >
                              <option value="refund_due">Refund due</option>
                              <option value="replacement_pending">Replacement pending</option>
                              <option value="no_action">No action</option>
                            </select>
                          </label>
                          <label>Notes
                            <input
                              value={resolveForm.notes}
                              onChange={(e) => setResolveForm({ ...resolveForm, notes: e.target.value })}
                            />
                          </label>
                          <button type="button" onClick={() => handleResolve(c)}>Confirm resolution</button>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <nav className="orders-pagination" aria-label="Return request pages">
        <button type="button" onClick={goPrevious} disabled={page <= 1 || loading}>
          Previous
        </button>
        <span aria-live="polite">Page {page}</span>
        <button type="button" onClick={goNext} disabled={!hasMore || loading}>
          Next
        </button>
      </nav>

      {dialog && (
        <div className="reason-dialog-backdrop">
          <div
            className="reason-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="return-dialog-title"
            ref={dialogRef}
          >
            <h2 id="return-dialog-title">{dialog.title}</h2>
            <p className="text-zinc-400 text-sm">{dialog.message}</p>

            {dialog.requireReason && (
              <>
                <label htmlFor="return-dialog-reason">Reason</label>
                <textarea
                  id="return-dialog-reason"
                  ref={dialogInputRef}
                  value={dialogReason}
                  onChange={(e) => {
                    setDialogReason(e.target.value);
                    setDialogError(null);
                  }}
                  rows={3}
                  maxLength={500}
                  disabled={resolving !== null}
                />
              </>
            )}
            {dialogError && <p className="error" role="alert">{dialogError}</p>}

            <div className="form-actions">
              <button type="button" onClick={confirmDialog} disabled={resolving !== null}>
                {resolving !== null ? 'Working...' : dialog.confirmLabel}
              </button>
              <button type="button" onClick={closeDialog} disabled={resolving !== null}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminReturnsPage;
