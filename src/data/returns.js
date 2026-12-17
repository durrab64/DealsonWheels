/**
 * Returns and refunds helpers (P3-CP5.2).
 *
 * Client-side eligibility hints and the request-intake transaction. The
 * Firestore Rules are the authority for what may be written; this module
 * never writes refund, inspection or restock fields.
 *
 * Approved policy:
 * - Eligible orders: delivered or completed.
 * - Window: seven calendar days from deliveredAt, inclusive through the end
 *   of the seventh day in Pakistan Standard Time (OD-6).
 * - Reasons: incorrect, damaged, defective (D13.2).
 * - Resolution preference: refund or replacement (replacement is not a
 *   promise - OD-5/OD-8).
 */

import { createMoney, formatMoney } from './money.js';

export const RETURN_REASONS = ['incorrect', 'damaged', 'defective'];
export const RETURN_RESOLUTIONS = ['refund', 'replacement'];
export const RETURN_WINDOW_DAYS = 7;
export const ELIGIBLE_ORDER_STATUSES = ['delivered', 'completed'];

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const REASON_LABELS = {
    incorrect: 'Incorrect item received',
    damaged: 'Item arrived damaged',
    defective: 'Item is defective',
};

export const RESOLUTION_LABELS = {
    refund: 'Refund',
    replacement: 'Replacement (subject to review and availability)',
};

export const RETURN_STATUS_LABELS = {
    requested: 'Requested',
    approved: 'Approved',
    rejected: 'Rejected',
    received: 'Item received',
    inspected: 'Inspected',
    resolved: 'Resolved',
};

export const RETURN_RESOLUTION_LABELS = {
    refund_due: 'refund due (not paid)',
    replacement_pending: 'replacement pending (not fulfilled)',
    no_action: 'no action',
};

// Manual refund tracking labels (P3-CP5.4.1). These are ADMIN ATTESTATIONS,
// never independent bank or wallet verification.
export const REFUND_STATUS_LABELS = {
    pending: 'Pending - approved, not recorded as sent',
    paid: 'Paid - administrator recorded payment sent (not bank-verified)',
    verified: 'Verified - administrator confirmed customer receipt',
    failed: 'Failed - payment attempt failed',
};

/**
 * Format a stored paisa amount safely. Malformed or missing historical values
 * render as unavailable instead of crashing the UI or inventing a number.
 */
export const formatRefundAmount = (amountMinor) =>
    Number.isSafeInteger(amountMinor) && amountMinor >= 0
        ? formatMoney(createMoney(amountMinor))
        : 'Amount unavailable';

/** Convert a Firestore Timestamp, Date, number or {seconds} to milliseconds. */
export const toMillis = (value) => {
    if (value == null) return null;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (value instanceof Date) return value.getTime();
    if (typeof value.toMillis === 'function') {
        try {
            const ms = value.toMillis();
            return Number.isFinite(ms) ? ms : null;
        } catch {
            return null;
        }
    }
    if (typeof value.seconds === 'number') return value.seconds * 1000;
    return null;
};

/**
 * Exclusive millisecond bound of the return window: end of the 7th calendar
 * day after delivery, Pakistan Standard Time. Must match the rules helper.
 *
 * @param {unknown} deliveredAt
 * @returns {number | null}
 */
export const pktReturnDeadline = (deliveredAt) => {
    const deliveredMs = toMillis(deliveredAt);
    if (deliveredMs == null) return null;
    // Shift into "PKT wall clock as if UTC", floor to the calendar day, then
    // move to the start of the 8th day (= end of the 7th, exclusive) and
    // shift back to the real epoch.
    const local = deliveredMs + PKT_OFFSET_MS;
    const dayStart = local - (local % DAY_MS);
    return dayStart + (RETURN_WINDOW_DAYS + 1) * DAY_MS - PKT_OFFSET_MS;
};

/**
 * Whether an order may receive a return request.
 *
 * @param {object | null} order
 * @param {number} [nowMs]
 * @returns {{ eligible: boolean, reason: string, deadlineMs: number | null }}
 */
export const getReturnEligibility = (order, nowMs = Date.now()) => {
    if (!order) {
        return { eligible: false, reason: 'missing-order', deadlineMs: null };
    }
    if (!ELIGIBLE_ORDER_STATUSES.includes(order.status)) {
        return { eligible: false, reason: 'order-not-delivered', deadlineMs: null };
    }
    const deliveredMs = toMillis(order.deliveredAt);
    if (deliveredMs == null) {
        return { eligible: false, reason: 'missing-delivery-timestamp', deadlineMs: null };
    }
    const deadlineMs = pktReturnDeadline(deliveredMs);
    if (nowMs >= deadlineMs) {
        return { eligible: false, reason: 'return-window-expired', deadlineMs };
    }
    return { eligible: true, reason: 'eligible', deadlineMs };
};

/** Format a millisecond deadline for display. */
export const formatDeadline = (deadlineMs) =>
    deadlineMs == null ? 'Unavailable' : new Date(deadlineMs).toLocaleString();

/**
 * Validate a request draft before writing.
 *
 * @param {object} params
 * @returns {string | null} error message or null
 */
export const validateReturnDraft = ({
    item,
    quantity,
    reason,
    resolutionPreference,
    remainingQuantity,
}) => {
    if (!item) return 'Choose an item to return.';
    if (!RETURN_REASONS.includes(reason)) return 'Choose a valid reason.';
    if (!RETURN_RESOLUTIONS.includes(resolutionPreference)) {
        return 'Choose refund or replacement.';
    }
    if (!Number.isInteger(quantity) || quantity < 1) return 'Quantity must be at least 1.';
    if (quantity > item.quantity) return 'Quantity exceeds the ordered quantity.';
    if (Number.isInteger(remainingQuantity) && quantity > remainingQuantity) {
        return `Only ${remainingQuantity} unit(s) remain eligible for this item.`;
    }
    return null;
};

/**
 * Submit a return request: atomically create the case and set/update the
 * per-item lock. Rules validate ownership, eligibility, quantities and
 * protected fields; a concurrent duplicate conflicts and is rejected.
 */
export const submitReturnRequest = async ({
    order,
    item,
    quantity,
    reason,
    description = '',
    resolutionPreference,
}) => {
    const eligibility = getReturnEligibility(order);
    if (!eligibility.eligible) {
        throw new Error('This order is not eligible for a return request.');
    }

    const { getFirestore, doc, collection, runTransaction, serverTimestamp } =
        await import('firebase/firestore');
    const { app } = await import('../firebase/config.js');
    const db = getFirestore(app);

    const caseRef = doc(collection(db, 'returnRequests'));
    const lockRef = doc(db, 'returnItemLocks', `${order.id}_${item.productId}`);

    await runTransaction(db, async (tx) => {
        const lockSnap = await tx.get(lockRef);
        if (lockSnap.exists() && lockSnap.data().activeCaseId) {
            throw new Error('An active return request already exists for this item.');
        }
        const remaining = lockSnap.exists()
            ? lockSnap.data().remainingQuantity
            : item.quantity;
        if (quantity > remaining) {
            throw new Error(`Only ${remaining} unit(s) remain eligible for this item.`);
        }

        tx.set(caseRef, {
            schema: 'dealsonwheels.return-request',
            version: 1,
            orderId: order.id,
            customerUid: order.customerUid,
            productId: item.productId,
            productName: item.productName,
            unitPriceMinor: item.unitPriceMinor,
            quantity,
            reason,
            description: String(description).slice(0, 1000),
            resolutionPreference,
            status: 'requested',
            requestedAt: serverTimestamp(),
            deliveredAt: order.deliveredAt,
            windowEndsAt: new Date(pktReturnDeadline(order.deliveredAt)),
            lockId: `${order.id}_${item.productId}`,
            orderItem: item,
        });

        if (lockSnap.exists()) {
            tx.update(lockRef, {
                activeCaseId: caseRef.id,
                updatedAt: serverTimestamp(),
            });
        } else {
            tx.set(lockRef, {
                schema: 'dealsonwheels.return-item-lock',
                version: 1,
                orderId: order.id,
                productId: item.productId,
                customerUid: order.customerUid,
                orderedQuantity: item.quantity,
                remainingQuantity: item.quantity,
                activeCaseId: caseRef.id,
                updatedAt: serverTimestamp(),
            });
        }
    });

    return caseRef.id;
};

/**
 * Run one audited admin transition: update the case, optionally update its
 * item lock, and append exactly one history event. The Firestore Rules
 * validate every field and the history event itself.
 */
const runAdminTransition = async ({
    caseId,
    adminUid,
    reason = '',
    expectedStatus,
    caseUpdate,
    historyAction,
    lockUpdate,
}) => {
    if (!adminUid) throw new Error('Admin identity is required.');

    const { getFirestore, doc, collection, runTransaction, serverTimestamp } =
        await import('firebase/firestore');
    const { app } = await import('../firebase/config.js');
    const db = getFirestore(app);
    const caseRef = doc(db, 'returnRequests', caseId);

    await runTransaction(db, async (tx) => {
        const caseSnap = await tx.get(caseRef);
        if (!caseSnap.exists()) throw new Error('Return request not found.');
        const current = caseSnap.data();
        if (expectedStatus && current.status !== expectedStatus) {
            throw new Error(`Request must be ${expectedStatus} for this action.`);
        }

        const lockRef = doc(db, 'returnItemLocks', current.lockId);
        const lockSnap = await tx.get(lockRef);
        const historyRef = doc(collection(db, 'returnRequests', caseId, 'history'));

        const next = {
            ...caseUpdate(current, serverTimestamp),
            adminUid,
            adminReason: reason || '',
            lastEventId: historyRef.id,
            updatedAt: serverTimestamp(),
        };

        if (lockUpdate) {
            if (!lockSnap.exists()) throw new Error('Return item lock not found.');
            tx.update(lockRef, {
                ...lockUpdate(lockSnap.data(), next),
                updatedAt: serverTimestamp(),
            });
        }

        tx.update(caseRef, next);
        tx.set(historyRef, {
            fromStatus: current.status,
            toStatus: next.status,
            by: adminUid,
            at: serverTimestamp(),
            reason: reason || '',
            action: historyAction,
        });
    });
};

/**
 * Approve or reject a request. Rejection clears the item lock (remaining
 * quantity unchanged) so a later eligible request can be made.
 */
export const resolveReturnRequest = async ({ caseId, status, adminUid, reason = '' }) => {
    if (!['approved', 'rejected'].includes(status)) {
        throw new Error('Invalid resolution.');
    }
    await runAdminTransition({
        caseId,
        adminUid,
        reason,
        expectedStatus: undefined,
        caseUpdate: () => ({ status }),
        historyAction: status,
        lockUpdate: status === 'rejected'
            ? () => ({ activeCaseId: null })
            : null,
    });
};

/** approved -> received (goods physically arrived). */
export const receiveReturnRequest = async ({ caseId, adminUid, reason = '' }) => {
    await runAdminTransition({
        caseId,
        adminUid,
        reason,
        expectedStatus: 'approved',
        caseUpdate: (current, ts) => ({
            status: 'received',
            receivedAt: ts(),
            receivedBy: adminUid,
        }),
        historyAction: 'received',
    });
};

/** received -> inspected (records the per-item inspection). */
export const inspectReturnRequest = async ({
    caseId,
    adminUid,
    quantityReceived,
    condition,
    resellable,
    notes = '',
    reason = '',
}) => {
    if (!Number.isInteger(quantityReceived) || quantityReceived < 1) {
        throw new Error('Inspected quantity must be at least 1.');
    }
    if (!condition || !String(condition).trim()) {
        throw new Error('Condition is required.');
    }
    await runAdminTransition({
        caseId,
        adminUid,
        reason,
        expectedStatus: 'received',
        caseUpdate: (current, ts) => ({
            status: 'inspected',
            inspection: {
                quantityReceived,
                condition: String(condition).trim(),
                notes: String(notes).slice(0, 1000),
                resellable: Boolean(resellable),
                inspectedBy: adminUid,
                inspectedAt: ts(),
            },
        }),
        historyAction: 'inspected',
    });
};

/**
 * inspected -> resolved. Clears the lock and reduces the remaining eligible
 * quantity unless the outcome is `no_action`. It does NOT pay a refund or
 * fulfil a replacement.
 */
export const resolveReturnCase = async ({
    caseId,
    adminUid,
    resolutionType,
    notes = '',
    reason = '',
}) => {
    if (!['refund_due', 'replacement_pending', 'no_action'].includes(resolutionType)) {
        throw new Error('Invalid resolution type.');
    }
    await runAdminTransition({
        caseId,
        adminUid,
        reason,
        expectedStatus: 'inspected',
        caseUpdate: (current, ts) => ({
            status: 'resolved',
            resolution: {
                type: resolutionType,
                notes: String(notes).slice(0, 1000),
                resolvedBy: adminUid,
                resolvedAt: ts(),
            },
        }),
        historyAction: 'resolved',
        lockUpdate: (lock, next) => ({
            activeCaseId: null,
            remainingQuantity:
                lock.remainingQuantity -
                (next.resolution.type === 'no_action'
                    ? 0
                    : next.inspection.quantityReceived),
        }),
    });
};

// ---------------------------------------------------------------------------
// Manual refund tracking (P3-CP5.4.1) - ADMIN ATTESTATIONS only.
// No transfer is executed and nothing is independently bank-verified.
// ---------------------------------------------------------------------------

/** Read the refund record for a case (owner or admin per rules). */
export const loadRefundForCase = async (caseId) => {
    const { getFirestore, doc, getDoc } = await import('firebase/firestore');
    const { app } = await import('../firebase/config.js');
    const snap = await getDoc(
        doc(getFirestore(app), 'returnRequests', caseId, 'refunds', caseId)
    );
    return snap.exists() ? { id: snap.id, ...snap.data() } : null;
};

const runRefundTransition = async ({
    caseId,
    adminUid,
    reason,
    historyAction,
    buildNext,
}) => {
    if (!adminUid) throw new Error('Admin identity is required.');
    const trimmedReason = String(reason || '').trim();
    if (!trimmedReason) throw new Error('A reason is required.');

    const { getFirestore, doc, collection, runTransaction, serverTimestamp } =
        await import('firebase/firestore');
    const { app } = await import('../firebase/config.js');
    const db = getFirestore(app);

    const caseRef = doc(db, 'returnRequests', caseId);
    const refundRef = doc(db, 'returnRequests', caseId, 'refunds', caseId);
    const historyRef = doc(
        collection(db, 'returnRequests', caseId, 'refunds', caseId, 'history')
    );

    await runTransaction(db, async (tx) => {
        const caseSnap = await tx.get(caseRef);
        if (!caseSnap.exists()) throw new Error('Return case not found.');
        const refundSnap = await tx.get(refundRef);
        const current = refundSnap.exists() ? refundSnap.data() : null;

        const next = buildNext({
            caseData: caseSnap.data(),
            current,
            eventId: historyRef.id,
            ts: serverTimestamp,
            adminUid,
            reason: trimmedReason,
        });

        if (refundSnap.exists()) tx.update(refundRef, next);
        else tx.set(refundRef, next);

        tx.set(historyRef, {
            fromStatus: current?.status || 'none',
            toStatus: next.status,
            by: adminUid,
            at: serverTimestamp(),
            reason: trimmedReason,
            action: historyAction,
        });
    });
};

/** Create the single pending refund record for a resolved refund_due case. */
export const createRefundRecord = async ({ caseId, adminUid, reason }) =>
    runRefundTransition({
        caseId,
        adminUid,
        reason,
        historyAction: 'pending',
        buildNext: ({ caseData, current, eventId, ts, adminUid: uid, reason: why }) => {
            if (current) throw new Error('A refund record already exists for this case.');
            if (caseData.status !== 'resolved' || caseData.resolution?.type !== 'refund_due') {
                throw new Error('Case is not eligible for a refund.');
            }
            const quantity = caseData.inspection?.quantityReceived;
            const unitPriceMinor = caseData.unitPriceMinor;
            if (!Number.isInteger(quantity) || !Number.isInteger(unitPriceMinor)) {
                throw new Error('Case lacks an inspected quantity or unit price.');
            }
            const lineTotalMinor = quantity * unitPriceMinor;
            return {
                schema: 'dealsonwheels.refund',
                version: 1,
                orderId: caseData.orderId,
                caseId,
                customerUid: caseData.customerUid,
                productId: caseData.productId,
                quantity,
                unitPriceMinor,
                lineTotalMinor,
                eligibleAmountMinor: lineTotalMinor,
                // OD-3 remains open: never refund the delivery fee here.
                deliveryFeeRefundMinor: 0,
                approvedAmountMinor: lineTotalMinor,
                status: 'pending',
                createdAt: ts(),
                createdBy: uid,
                adminReason: why,
                updatedAt: ts(),
                lastEventId: eventId,
            };
        },
    });

/** pending -> paid (admin attests the payment was sent). */
export const markRefundPaid = async ({
    caseId,
    adminUid,
    method,
    referenceMasked,
    reason,
}) => {
    if (!['bank_transfer', 'mobile_wallet'].includes(method)) {
        throw new Error('Choose bank transfer or mobile wallet.');
    }
    const masked = String(referenceMasked || '').trim().slice(0, 40);
    if (!masked) throw new Error('A masked payment reference is required.');
    return runRefundTransition({
        caseId,
        adminUid,
        reason,
        historyAction: 'paid',
        buildNext: ({ current, eventId, ts, adminUid: uid, reason: why }) => {
            if (!current || current.status !== 'pending') {
                throw new Error('Refund must be pending to record a payment.');
            }
            return {
                ...current,
                status: 'paid',
                method,
                referenceMasked: masked,
                paidAt: ts(),
                paidBy: uid,
                adminReason: why,
                updatedAt: ts(),
                lastEventId: eventId,
            };
        },
    });
};

/** paid -> verified (admin attests the customer confirmed receipt). */
export const markRefundVerified = async ({ caseId, adminUid, reason }) =>
    runRefundTransition({
        caseId,
        adminUid,
        reason,
        historyAction: 'verified',
        buildNext: ({ current, eventId, ts, adminUid: uid, reason: why }) => {
            if (!current || current.status !== 'paid') {
                throw new Error('Refund must be paid before verification.');
            }
            return {
                ...current,
                status: 'verified',
                verifiedAt: ts(),
                verifiedBy: uid,
                adminReason: why,
                updatedAt: ts(),
                lastEventId: eventId,
            };
        },
    });

/** pending|paid -> failed (terminal). */
export const markRefundFailed = async ({ caseId, adminUid, reason }) =>
    runRefundTransition({
        caseId,
        adminUid,
        reason,
        historyAction: 'failed',
        buildNext: ({ current, eventId, ts, reason: why }) => {
            if (!current || !['pending', 'paid'].includes(current.status)) {
                throw new Error('Only a pending or paid refund can fail.');
            }
            return {
                ...current,
                status: 'failed',
                adminReason: why,
                updatedAt: ts(),
                lastEventId: eventId,
            };
        },
    });
