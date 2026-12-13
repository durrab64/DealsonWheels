import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getFirestore, collection, query, orderBy, limit, getDocs } from 'firebase/firestore';
import { app } from '../firebase/config.js';
import { REASON_LABELS, REFUND_STATUS_LABELS } from '../data/returns';
import { formatMoney, createMoney } from '../data/money';
import './AdminOrdersPage.css';

const db = getFirestore(app);

const RETURN_LIMIT = 50;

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
  const [reloadToken, setReloadToken] = useState(0);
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

  useEffect(() => {
    if (!user || !isAdmin) {
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const snap = await getDocs(
          query(
            collection(db, 'returnRequests'),
            orderBy('requestedAt', 'desc'),
            limit(RETURN_LIMIT)
          )
        );
        if (!cancelled) {
          setCases(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        }
      } catch (err) {
        if (!cancelled) setError(err.message || 'Failed to load return requests');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [user, isAdmin, reloadToken]);

  const run = async (caseId, fn) => {
    if (resolving) return;
    setResolving(caseId);
    setError(null);
    try {
      await fn();
      setReloadToken((n) => n + 1);
    } catch (err) {
      setError(err?.message || 'Action failed');
    } finally {
      setResolving(null);
    }
  };

  const handleDecision = (c, status) => {
    let reason = '';
    if (status === 'rejected') {
      reason = window.prompt('Reason for rejection (required):') || '';
      if (!reason.trim()) return;
    } else if (!window.confirm('Approve this return request?')) {
      return;
    }
    run(c.id, async () => {
      const { resolveReturnRequest } = await import('../data/returns');
      await resolveReturnRequest({ caseId: c.id, status, adminUid, reason });
    });
  };

  const handleReceive = (c) => {
    if (!window.confirm('Mark the returned goods as received?')) return;
    run(c.id, async () => {
      const { receiveReturnRequest } = await import('../data/returns');
      await receiveReturnRequest({ caseId: c.id, adminUid });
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
    const reason = window.prompt('Reason for resolution (required):') || '';
    if (!reason.trim()) return;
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
      setReloadToken((n) => n + 1);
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
            Approved: {formatMoney(createMoney(refundData.approvedAmountMinor))} ·
            Delivery fee refund: {formatMoney(createMoney(refundData.deliveryFeeRefundMinor || 0))}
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
    const reason = window.prompt('Reason for rejection (required):') || '';
    if (!reason.trim()) return;
    run(c.id, async () => {
      const { resolveReturnRequest } = await import('../data/returns');
      await resolveReturnRequest({ caseId: c.id, status: 'rejected', adminUid, reason });
    });
  };

  if (isLoading) {
    return (
      <div className="admin-orders-page">
        <h1>Return Requests</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="admin-orders-page">
        <h1>Return Requests</h1>
        <p>Please sign in.</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="admin-orders-page">
        <h1>Return Requests</h1>
        <p>Access denied. Admin privileges required.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="admin-orders-page">
        <h1>Return Requests</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="admin-orders-page">
        <h1>Return Requests</h1>
        <p className="error" role="alert">{error}</p>
        <button type="button" onClick={() => setReloadToken((n) => n + 1)}>Retry</button>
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
    <div className="admin-orders-page">
      <h1>Return Requests</h1>
      <p className="overview-note">
        Latest {RETURN_LIMIT} requests. A resolved case is administratively recorded only -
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
    </div>
  );
};

export default AdminReturnsPage;
