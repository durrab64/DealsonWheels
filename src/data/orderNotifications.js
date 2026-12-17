/**
 * Derived in-app notifications (P3-CP7).
 *
 * Notifications are computed at read time from already-authorized order data.
 * Nothing is written to Firestore, and no notification content is ever read
 * from local storage. The order documents are written only by trusted Cloud
 * Functions, so every derived event is backed by evidence.
 *
 * Pure module: no Firebase imports.
 */

import { createMoney, formatMoney } from './money.js';

const STATUS_EVENTS = {
    pending: { type: 'order_placed', title: 'Order placed' },
    confirmed: { type: 'order_confirmed', title: 'Order confirmed' },
    rejected: { type: 'order_rejected', title: 'Order rejected' },
    cancelled: { type: 'order_cancelled', title: 'Order cancelled' },
    shipped: { type: 'order_dispatched', title: 'Order dispatched' },
    out_for_delivery: { type: 'out_for_delivery', title: 'Out for delivery' },
    delivery_failed: { type: 'delivery_failed', title: 'Delivery failed' },
    delivered: { type: 'order_delivered', title: 'Order delivered' },
    completed: { type: 'order_completed', title: 'Order completed' },
};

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

const describe = (order, entry) => {
    const orderRef = order.orderId || order.id;
    const reason = typeof entry.reason === 'string' && entry.reason.trim()
        ? entry.reason.trim()
        : null;

    switch (entry.status) {
        case 'pending':
            return `Order ${orderRef} placed.`;
        case 'confirmed':
            return `Order ${orderRef} confirmed by the shop.`;
        case 'rejected':
            return `Order ${orderRef} rejected${reason ? `: ${reason}` : '.'}`;
        case 'cancelled':
            if (entry.actorRole === 'customer') {
                return `You cancelled order ${orderRef}.`;
            }
            if (entry.actorRole === 'admin') {
                return `Order ${orderRef} was cancelled by the shop${reason ? `: ${reason}` : '.'}`;
            }
            // Actor unknown (historical entries): never infer who cancelled.
            return `Order ${orderRef} was cancelled${reason ? `: ${reason}` : '.'}`;
        case 'shipped':
            return `Order ${orderRef} has been dispatched.`;
        case 'out_for_delivery':
            return `Order ${orderRef} is out for delivery.`;
        case 'delivery_failed':
            return `Delivery of order ${orderRef} failed${reason ? `: ${reason}` : '.'}`;
        case 'delivered':
            return `Order ${orderRef} was delivered.`;
        case 'completed':
            return `Order ${orderRef} is complete.`;
        default:
            return `Order ${orderRef}: ${entry.status}.`;
    }
};

const RETURN_STATUS_EVENTS = {
    requested: { type: 'return_requested', title: 'Return requested' },
    approved: { type: 'return_approved', title: 'Return approved' },
    rejected: { type: 'return_rejected', title: 'Return rejected' },
    received: { type: 'return_received', title: 'Returned item received' },
    inspected: { type: 'return_inspected', title: 'Returned item inspected' },
    resolved: { type: 'return_resolved', title: 'Return case resolved' },
};

const REFUND_STATUS_EVENTS = {
    pending: { type: 'refund_pending', title: 'Refund recorded - not sent' },
    paid: { type: 'refund_paid', title: 'Refund recorded as sent' },
    verified: { type: 'refund_verified', title: 'Refund receipt confirmed' },
    failed: { type: 'refund_failed', title: 'Refund attempt failed' },
};

const RETURN_HISTORY_EVENTS = {
    approved: { type: 'return_approved', title: 'Return approved' },
    rejected: { type: 'return_rejected', title: 'Return rejected' },
    received: { type: 'return_received', title: 'Returned item received' },
    inspected: { type: 'return_inspected', title: 'Returned item inspected' },
    resolved: { type: 'return_resolved', title: 'Return case resolved' },
};

const REFUND_HISTORY_EVENTS = {
    pending: { type: 'refund_pending', title: 'Refund recorded - not sent' },
    paid: { type: 'refund_paid', title: 'Refund recorded as sent' },
    verified: { type: 'refund_verified', title: 'Refund receipt confirmed' },
    failed: { type: 'refund_failed', title: 'Refund attempt failed' },
};

const describeReturnHistory = (returnCase, event) => {
    const product = returnCase.productName || 'your item';
    switch (event.action) {
        case 'approved':
            return `Your return request for ${product} was approved.`;
        case 'rejected':
            return event.fromStatus === 'inspected'
                ? `Your return case for ${product} was rejected after inspection.`
                : `Your return request for ${product} was rejected.`;
        case 'received':
            return `We received your returned ${product}.`;
        case 'inspected':
            return `Your returned ${product} was inspected.`;
        case 'resolved': {
            const type = returnCase.resolution?.type;
            if (type === 'replacement_pending') {
                return 'A replacement is pending review - it has not been shipped.';
            }
            if (type === 'no_action') {
                return 'Your return case was closed without a refund or replacement.';
            }
            return 'Your refund was approved - it has not been paid yet.';
        }
        default:
            return `Your return case for ${product}: ${event.toStatus}.`;
    }
};

const describeReturnCase = (returnCase) => {
    const product = returnCase.productName || 'your item';
    switch (returnCase.status) {
        case 'requested':
            return `Your return request for ${product} was submitted.`;
        case 'approved':
            return `Your return request for ${product} was approved.`;
        case 'rejected':
            return `Your return request for ${product} was rejected.`;
        case 'received':
            return `We received your returned ${product}.`;
        case 'inspected':
            return `Your returned ${product} was inspected.`;
        case 'resolved':
            if (returnCase.resolution?.type === 'replacement_pending') {
                return 'A replacement is pending review - it has not been shipped.';
            }
            if (returnCase.resolution?.type === 'no_action') {
                return 'Your return case was closed without a refund or replacement.';
            }
            return 'Your refund was approved - it has not been paid yet.';
        default:
            return `Your return case for ${product}: ${returnCase.status}.`;
    }
};

const describeRefund = (refund, amountText) => {
    switch (refund.status) {
        case 'pending':
            return `A refund record${amountText ? ` of ${amountText}` : ''} was created - it has not been sent yet.`;
        case 'paid':
            return 'The shop recorded your refund as sent - receipt is not yet confirmed.';
        case 'verified':
            return 'Your refund receipt was confirmed by the shop.';
        case 'failed':
            return 'The refund attempt failed - the shop will follow up.';
        default:
            return `Refund status: ${refund.status}.`;
    }
};

/**
 * Derive one notification per stored order event.
 *
 * Event ID is deterministic (`orderId:history:<index>` or
 * `orderId:cod:<millis>`), so the same data always yields the same IDs and
 * duplicates cannot appear.
 *
 * Return/refund events are derived from the authoritative return case and
 * refund records when supplied; their IDs are `caseId:case:<status>` and
 * `caseId:refund:<status>`. No bank/wallet details are included.
 *
 * @param {Array<object>} orders Orders the caller is authorized to read
 * @param {{ returnCases?: Array<object>, refundsByCase?: Record<string, object> }} [extras]
 * @returns {Array<object>} Notifications sorted newest first
 */
export const deriveNotifications = (
    orders,
    {
        returnCases = [],
        refundsByCase = {},
        caseHistoryByCase = {},
        refundHistoryByCase = {},
    } = {}
) => {
    const notifications = [];

    for (const order of Array.isArray(orders) ? orders : []) {
        if (!order || typeof order !== 'object') continue;
        const orderKey = order.id || order.orderId;
        if (!orderKey) continue;

        const history = Array.isArray(order.statusHistory) ? order.statusHistory : [];
        history.forEach((entry, index) => {
            if (!entry || typeof entry !== 'object' || !entry.status) return;
            const meta = STATUS_EVENTS[entry.status];
            if (!meta) return;
            const atMillis = toMillis(entry.at);
            // ID INVARIANT: history events are identified by their CURRENT
            // array index. The trusted lifecycle writer only appends entries,
            // so existing IDs (and the device-local read state keyed by them)
            // stay stable. Reordering, deleting or rewriting history entries
            // would remap notification IDs and silently invalidate read
            // state; do not do that without a migration.
            notifications.push({
                id: `${orderKey}:history:${index}`,
                type: meta.type,
                title: meta.title,
                message: describe(order, entry),
                orderId: orderKey,
                orderRef: order.orderId || orderKey,
                atMillis,
                source: 'order-history',
            });
        });

        // COD collection is recorded outside statusHistory.
        if (order.paymentStatus === 'collected') {
            const atMillis = toMillis(order.paymentCollectedAt);
            const amount = Number.isSafeInteger(order.paymentCollectedAmountMinor)
                ? formatMoney(createMoney(order.paymentCollectedAmountMinor))
                : null;
            notifications.push({
                id: `${orderKey}:cod:${atMillis ?? 'unknown'}`,
                type: 'cod_collected',
                title: 'COD payment received',
                message: amount
                    ? `${amount} received for order ${order.orderId || orderKey}.`
                    : `COD payment received for order ${order.orderId || orderKey}.`,
                orderId: orderKey,
                orderRef: order.orderId || orderKey,
                atMillis,
                source: 'payment-record',
            });
        }
    }

    // Return case and refund events.
    //
    // Durable history is preferred: every persisted transition event yields
    // one notification with a stable ID (`caseId:history:<eventId>` or
    // `caseId:refund-history:<eventId>`), so earlier notifications survive
    // later transitions. The current-status fallback runs ONLY when a record
    // has no history, keeping legacy records visible without duplicates.
    for (const returnCase of Array.isArray(returnCases) ? returnCases : []) {
        if (!returnCase || typeof returnCase.id !== 'string') continue;

        const caseHistory = Array.isArray(caseHistoryByCase[returnCase.id])
            ? caseHistoryByCase[returnCase.id]
            : [];
        if (caseHistory.length > 0) {
            // Count each target status: the legacy read-state alias is only
            // attached when the status is unambiguous (exactly one event).
            const statusCounts = {};
            for (const event of caseHistory) {
                const s = event?.toStatus;
                if (s) statusCounts[s] = (statusCounts[s] || 0) + 1;
            }
            for (const event of caseHistory) {
                if (!event || !event.id) continue;
                const meta = RETURN_HISTORY_EVENTS[event.action] || {
                    type: `return_${event.toStatus || 'update'}`,
                    title: 'Return update',
                };
                notifications.push({
                    id: `${returnCase.id}:history:${event.id}`,
                    // Pre-CP6.1.2 read marks used the status-based ID. It is
                    // mapped only when this status is unique in the history,
                    // so earlier events are never marked read by mistake.
                    legacyId:
                        event.toStatus && statusCounts[event.toStatus] === 1
                            ? `${returnCase.id}:case:${event.toStatus}`
                            : null,
                    type: meta.type,
                    title: meta.title,
                    message: describeReturnHistory(returnCase, event),
                    orderId: returnCase.orderId,
                    orderRef: returnCase.orderId,
                    atMillis: toMillis(event.at),
                    source: 'return-history',
                });
            }
        } else {
            // Legacy fallback: original status-based ID preserved.
            const caseMeta = RETURN_STATUS_EVENTS[returnCase.status];
            if (caseMeta) {
                notifications.push({
                    id: `${returnCase.id}:case:${returnCase.status}`,
                    type: caseMeta.type,
                    title: caseMeta.title,
                    message: describeReturnCase(returnCase),
                    orderId: returnCase.orderId,
                    orderRef: returnCase.orderId,
                    atMillis: toMillis(returnCase.updatedAt ?? returnCase.requestedAt),
                    source: 'return-case',
                });
            }
        }

        const refund = refundsByCase[returnCase.id];
        if (!refund) continue;
        const amountText = Number.isSafeInteger(refund.approvedAmountMinor)
            ? formatMoney(createMoney(refund.approvedAmountMinor))
            : null;
        const refundHistory = Array.isArray(refundHistoryByCase[returnCase.id])
            ? refundHistoryByCase[returnCase.id]
            : [];

        if (refundHistory.length > 0) {
            const refundStatusCounts = {};
            for (const event of refundHistory) {
                const s = event?.toStatus;
                if (s) refundStatusCounts[s] = (refundStatusCounts[s] || 0) + 1;
            }
            for (const event of refundHistory) {
                if (!event || !event.id) continue;
                const meta = REFUND_HISTORY_EVENTS[event.action] || {
                    type: `refund_${event.toStatus || 'update'}`,
                    title: 'Refund update',
                };
                notifications.push({
                    id: `${returnCase.id}:refund-history:${event.id}`,
                    legacyId:
                        event.toStatus && refundStatusCounts[event.toStatus] === 1
                            ? `${returnCase.id}:refund:${event.toStatus}`
                            : null,
                    type: meta.type,
                    title: meta.title,
                    message: describeRefund({ status: event.toStatus }, amountText),
                    orderId: returnCase.orderId,
                    orderRef: returnCase.orderId,
                    atMillis: toMillis(event.at),
                    source: 'refund-history',
                });
            }
        } else {
            // Legacy fallback: original status-based ID preserved.
            const refundMeta = REFUND_STATUS_EVENTS[refund.status];
            if (refundMeta) {
                notifications.push({
                    id: `${returnCase.id}:refund:${refund.status}`,
                    type: refundMeta.type,
                    title: refundMeta.title,
                    message: describeRefund(refund, amountText),
                    orderId: returnCase.orderId,
                    orderRef: returnCase.orderId,
                    atMillis: toMillis(refund.updatedAt ?? refund.paidAt ?? refund.createdAt),
                    source: 'refund-record',
                });
            }
        }
    }

    // Deterministic de-duplication (first occurrence wins).
    const seen = new Set();
    const unique = notifications.filter((n) => {
        if (seen.has(n.id)) return false;
        seen.add(n.id);
        return true;
    });

    // Newest first. Events without a timestamp sort last so a missing
    // historical field is never presented as recent activity.
    return unique.sort((a, b) => {
        const am = a.atMillis;
        const bm = b.atMillis;
        if (am == null && bm == null) return a.id.localeCompare(b.id);
        if (am == null) return 1;
        if (bm == null) return -1;
        if (bm !== am) return bm - am;
        return a.id.localeCompare(b.id);
    });
};

export default deriveNotifications;
