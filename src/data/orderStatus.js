/**
 * Client-side order status metadata (P3-CP2).
 *
 * Statuses and transitions come from the shared lifecycle matrix, which the
 * Cloud Functions authority also consumes. This module is DISPLAY AND UX
 * ONLY: the server re-validates every transition. Never treat these helpers
 * as authorization.
 */

import lifecycle from '../../shared/order-lifecycle.json';

export const ORDER_STATUSES = lifecycle.statuses;

export const TERMINAL_STATUSES = lifecycle.terminalStatuses;

export const STATUS_LABELS = {
  pending: 'Pending review',
  confirmed: 'Confirmed',
  processing: 'Processing',
  shipped: 'Shipped',
  out_for_delivery: 'Out for delivery',
  delivery_failed: 'Delivery failed',
  delivered: 'Delivered',
  completed: 'Completed',
  cancelled: 'Cancelled',
  rejected: 'Rejected',
  returned: 'Returned',
};

export const statusLabel = (status) => STATUS_LABELS[status] || status;

const transitionsFor = (status, actor) =>
  lifecycle.transitions
    .filter((t) => t.from === status && (!actor || t.actors.includes(actor)))
    .map((t) => t.to);

/** Next statuses an admin can move the order to (UX hint only). */
export const nextAdminStatuses = (status) => transitionsFor(status, 'admin');

/** Whether the transition requires a reason (rejection, failure, cancel...). */
export const transitionRequiresReason = (from, to) =>
  Boolean(
    lifecycle.transitions.find((t) => t.from === from && t.to === to)
      ?.requiresReason
  );

/** Whether a customer may cancel an order in this status (D2/D15). */
export const canCustomerCancel = (status) =>
  transitionsFor(status, 'customer').includes('cancelled');
