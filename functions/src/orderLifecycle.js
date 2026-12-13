/**
 * Order lifecycle domain (P3-CP2).
 *
 * Single source of truth for statuses and transitions is
 * `shared/order-lifecycle.json`, consumed by both the Cloud Functions
 * authority and the client UI. This module adds server-side validation
 * (actors, required fields, payment gating) on top of that matrix.
 *
 * Pure module: no firebase imports, so it is testable in isolation.
 */

const lifecycle = require('../../shared/order-lifecycle.json');

const STATUSES = Object.freeze([...lifecycle.statuses]);
const TERMINAL_STATUSES = Object.freeze([...lifecycle.terminalStatuses]);

const STATUS_SET = new Set(STATUSES);
const TERMINAL_SET = new Set(TERMINAL_STATUSES);
const TRANSITIONS = lifecycle.transitions;

const PRE_DISPATCH_STATUSES = Object.freeze(['pending', 'confirmed', 'processing']);

const isValidStatus = (status) => STATUS_SET.has(status);

const findTransition = (from, to) =>
    TRANSITIONS.find((t) => t.from === from && t.to === to) || null;

const getAllowedTransitions = (from, actor) =>
    TRANSITIONS.filter((t) => t.from === from && (!actor || t.actors.includes(actor)));

const isTerminal = (status) => TERMINAL_SET.has(status);

/**
 * Validate a requested transition against the approved matrix and the
 * request context.
 *
 * @param {object} params
 * @param {string} params.from Current order status
 * @param {string} params.to Requested status
 * @param {'admin'|'customer'} params.actor
 * @param {string} [params.reason]
 * @param {'unpaid'|'collected'} [params.paymentStatus]
 * @param {number} [params.paymentCollectedAmountMinor]
 * @param {number} [params.orderTotalMinor]
 * @returns {{ ok: true } | { ok: false, code: string, message: string }}
 */
const validateTransition = ({
    from,
    to,
    actor,
    reason,
    paymentStatus,
    paymentCollectedAmountMinor,
    orderTotalMinor,
}) => {
    if (!isValidStatus(from)) {
        return { ok: false, code: 'invalid-status', message: `Unknown current status: ${from}` };
    }
    if (!isValidStatus(to)) {
        return { ok: false, code: 'invalid-status', message: `Unknown target status: ${to}` };
    }
    if (from === to) {
        return { ok: false, code: 'invalid-transition', message: 'Order is already in that status' };
    }
    if (isTerminal(from)) {
        return { ok: false, code: 'invalid-transition', message: `Order is ${from} (terminal)` };
    }

    const transition = findTransition(from, to);
    if (!transition) {
        return {
            ok: false,
            code: 'invalid-transition',
            message: `Transition ${from} -> ${to} is not allowed`,
        };
    }
    if (!transition.actors.includes(actor)) {
        return {
            ok: false,
            code: 'permission-denied',
            message: `Actor ${actor} may not perform ${from} -> ${to}`,
        };
    }

    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (transition.requiresReason && !trimmedReason) {
        return {
            ok: false,
            code: 'reason-required',
            message: `A reason is required for ${from} -> ${to}`,
        };
    }
    if (trimmedReason.length > 500) {
        return { ok: false, code: 'reason-too-long', message: 'Reason must be 500 characters or fewer' };
    }

    if (transition.requiresPaymentCollected) {
        if (paymentStatus !== 'collected') {
            return {
                ok: false,
                code: 'payment-required',
                message: 'COD payment must be collected before completing the order',
            };
        }
        if (
            Number.isSafeInteger(paymentCollectedAmountMinor) &&
            Number.isSafeInteger(orderTotalMinor) &&
            paymentCollectedAmountMinor !== orderTotalMinor
        ) {
            return {
                ok: false,
                code: 'payment-amount-mismatch',
                message: 'Collected amount does not match the order total',
            };
        }
    }

    return { ok: true };
};

/**
 * Whether a customer may cancel this order right now (D2/D15).
 * Ownership is checked separately by the caller.
 */
const canCustomerCancel = (status) =>
    PRE_DISPATCH_STATUSES.includes(status) &&
    getAllowedTransitions(status, 'customer').some((t) => t.to === 'cancelled');

module.exports = {
    STATUSES,
    TERMINAL_STATUSES,
    PRE_DISPATCH_STATUSES,
    TRANSITIONS,
    isValidStatus,
    isTerminal,
    findTransition,
    getAllowedTransitions,
    validateTransition,
    canCustomerCancel,
};
