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

/**
 * Derive one notification per stored order event.
 *
 * Event ID is deterministic (`orderId:history:<index>` or
 * `orderId:cod:<millis>`), so the same data always yields the same IDs and
 * duplicates cannot appear.
 *
 * @param {Array<object>} orders Orders the caller is authorized to read
 * @returns {Array<object>} Notifications sorted newest first
 */
export const deriveNotifications = (orders) => {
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
