import React, { useEffect, useMemo, useState } from 'react';
import { formatMoney, createMoney } from '../data/money';
import {
  RETURN_REASONS,
  RETURN_RESOLUTIONS,
  RETURN_STATUS_LABELS,
  RETURN_RESOLUTION_LABELS,
  REFUND_STATUS_LABELS,
  formatRefundAmount,
  REASON_LABELS,
  RESOLUTION_LABELS,
  getReturnEligibility,
  formatDeadline,
  validateReturnDraft,
} from '../data/returns';

/**
 * Customer return-request intake (P3-CP5.2).
 *
 * Only creates `returnRequests` documents (with their per-item lock) through
 * `submitReturnRequest`; Firestore Rules validate ownership, eligibility,
 * quantities and protected fields. Refund, inspection and restock fields are
 * never written here.
 */
const ReturnRequestSection = ({ order, user }) => {
  const [cases, setCases] = useState([]);
  const [casesLoading, setCasesLoading] = useState(false);
  const [casesError, setCasesError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [formOpen, setFormOpen] = useState(false);
  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [reason, setReason] = useState('');
  const [resolution, setResolution] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [refundStatuses, setRefundStatuses] = useState({});

  const checkRefund = async (caseId) => {
    try {
      const { loadRefundForCase } = await import('../data/returns');
      const data = await loadRefundForCase(caseId);
      setRefundStatuses((prev) => ({ ...prev, [caseId]: data || 'none' }));
    } catch (err) {
      setError(err.message || 'Could not load refund status');
    }
  };

  const uid = user?.uid || user?.id || null;
  const isOwner = Boolean(order) && order.customerUid === uid;
  const eligibility = useMemo(() => getReturnEligibility(order), [order]);

  useEffect(() => {
    if (!isOwner || !order?.id) return undefined;
    let cancelled = false;
    setCasesLoading(true);
    setCasesError(null);
    (async () => {
      try {
        const { getFirestore, collection, query, where, getDocs } =
          await import('firebase/firestore');
        const { app } = await import('../firebase/config.js');
        const db = getFirestore(app);
        const snap = await getDocs(
          query(
            collection(db, 'returnRequests'),
            where('customerUid', '==', uid),
            where('orderId', '==', order.id)
          )
        );
        if (!cancelled) {
          setCases(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        }
      } catch (err) {
        if (!cancelled) setCasesError(err.message || 'Failed to load return requests');
      } finally {
        if (!cancelled) setCasesLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [isOwner, order?.id, uid, reloadToken]);

  if (!isOwner || !order) return null;

  const items = Array.isArray(order.items) ? order.items : [];
  const selectedItem = items.find((item) => item.productId === productId) || null;
  const activeCase = cases.find(
    (c) => c.productId === productId && ['requested', 'approved'].includes(c.status)
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSuccess(null);

    const validation = validateReturnDraft({
      item: selectedItem,
      quantity: Number(quantity),
      reason,
      resolutionPreference: resolution,
      remainingQuantity: selectedItem?.quantity,
    });
    if (activeCase) {
      setError('An active return request already exists for this item.');
      return;
    }
    if (validation) {
      setError(validation);
      return;
    }

    setSubmitting(true);
    try {
      const { submitReturnRequest } = await import('../data/returns');
      await submitReturnRequest({
        order,
        item: selectedItem,
        quantity: Number(quantity),
        reason,
        description,
        resolutionPreference: resolution,
      });
      setSuccess('Your return request was submitted for review.');
      setFormOpen(false);
      setProductId('');
      setQuantity('1');
      setReason('');
      setResolution('');
      setDescription('');
      setReloadToken((n) => n + 1);
    } catch (err) {
      setError(err?.message || 'Could not submit the return request');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="return-section">
      <h2>Returns</h2>

      {eligibility.eligible ? (
        <p className="text-zinc-400 text-sm">
          You can request a return until {formatDeadline(eligibility.deadlineMs)}
          (seven calendar days after delivery, Pakistan time). Eligible reasons
          are incorrect, damaged or defective items.
        </p>
      ) : eligibility.reason === 'return-window-expired' ? (
        <p className="text-zinc-400 text-sm">
          The seven-day return window closed on {formatDeadline(eligibility.deadlineMs)}.
        </p>
      ) : eligibility.reason === 'missing-delivery-timestamp' ? (
        <p className="text-amber-400 text-sm">
          Returns are unavailable because no delivery timestamp is recorded.
        </p>
      ) : (
        <p className="text-zinc-400 text-sm">
          Returns are available after your order is delivered.
        </p>
      )}

      {casesError && <p className="error" role="alert">{casesError}</p>}
      {casesLoading && <p className="text-zinc-400 text-sm">Loading your return requests...</p>}
      {!casesLoading && (
        <button
          type="button"
          className="return-refresh-btn"
          onClick={() => setReloadToken((n) => n + 1)}
        >
          Refresh return status
        </button>
      )}

      {cases.length > 0 && (
        <ul className="return-case-list">
          {cases.map((c) => (
            <li key={c.id} className="return-case">
              <span>
                {c.productName} × {c.quantity}
                {' - '}
                {REASON_LABELS[c.reason] || c.reason}
              </span>
              <span className="return-case-status">{RETURN_STATUS_LABELS[c.status] || c.status}</span>
              <span className="text-zinc-400 text-sm">
                {c.resolutionPreference === 'replacement'
                  ? 'Replacement requested (pending review)'
                  : 'Refund requested'}
                {c.resolution
                  ? ` - outcome: ${RETURN_RESOLUTION_LABELS[c.resolution.type] || c.resolution.type}`
                  : ''}
              </span>
              {c.status === 'resolved' && c.resolution?.type === 'refund_due' && (
                <span className="text-zinc-400 text-sm">
                  {refundStatuses[c.id] === undefined ? (
                    <button type="button" onClick={() => checkRefund(c.id)}>
                      Check refund status
                    </button>
                  ) : refundStatuses[c.id] === 'none' ? (
                    'No refund record yet.'
                  ) : (
                    `${REFUND_STATUS_LABELS[refundStatuses[c.id].status] || refundStatuses[c.id].status} - ${formatRefundAmount(refundStatuses[c.id].approvedAmountMinor)}`
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      {success && <p className="return-success" role="status">{success}</p>}

      {eligibility.eligible && !formOpen && (
        <button type="button" onClick={() => setFormOpen(true)}>
          Request a return
        </button>
      )}

      {eligibility.eligible && formOpen && (
        <form className="return-form" onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="return-item">Item</label>
            <select
              id="return-item"
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              disabled={submitting}
            >
              <option value="">Select an item...</option>
              {items.map((item) => (
                <option key={item.productId} value={item.productId}>
                  {item.productName} (ordered {item.quantity})
                </option>
              ))}
            </select>
          </div>

          {activeCase && (
            <p className="text-amber-400 text-sm" role="status">
              An active return request already exists for this item.
            </p>
          )}

          <div className="form-group">
            <label htmlFor="return-quantity">Quantity</label>
            <input
              id="return-quantity"
              type="number"
              min="1"
              max={selectedItem?.quantity || 1}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div className="form-group">
            <label htmlFor="return-reason">Reason</label>
            <select
              id="return-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={submitting}
            >
              <option value="">Select a reason...</option>
              {RETURN_REASONS.map((r) => (
                <option key={r} value={r}>{REASON_LABELS[r]}</option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label htmlFor="return-resolution">Preferred resolution</label>
            <select
              id="return-resolution"
              value={resolution}
              onChange={(e) => setResolution(e.target.value)}
              disabled={submitting}
            >
              <option value="">Select...</option>
              {RETURN_RESOLUTIONS.map((r) => (
                <option key={r} value={r}>{RESOLUTION_LABELS[r]}</option>
              ))}
            </select>
            <span className="text-zinc-400 text-sm">
              Replacement is subject to admin review and availability.
            </span>
          </div>

          <div className="form-group">
            <label htmlFor="return-description">Description (optional)</label>
            <textarea
              id="return-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              maxLength={1000}
              disabled={submitting}
            />
          </div>

          {selectedItem && (
            <p className="text-zinc-400 text-sm">
              Item value: {formatMoney(createMoney(selectedItem.unitPriceMinor))} each
            </p>
          )}

          <div className="form-actions">
            <button type="submit" disabled={submitting || Boolean(activeCase)}>
              {submitting ? 'Submitting...' : 'Submit request'}
            </button>
            <button type="button" onClick={() => setFormOpen(false)} disabled={submitting}>
              Close
            </button>
          </div>
        </form>
      )}
    </section>
  );
};

export default ReturnRequestSection;
