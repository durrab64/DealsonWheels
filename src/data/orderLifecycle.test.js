import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const lifecycle = require('../../functions/src/orderLifecycle.js');

const APPROVED_STATUSES = [
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'out_for_delivery',
  'delivery_failed',
  'delivered',
  'completed',
  'cancelled',
  'rejected',
  'returned',
];

const baseContext = {
  reason: 'test reason',
  paymentStatus: 'collected',
  paymentCollectedAmountMinor: 1000,
  orderTotalMinor: 1000,
};

describe('order lifecycle domain', () => {
  it('defines exactly the 11 owner-approved statuses', () => {
    expect([...lifecycle.STATUSES].sort()).toEqual([...APPROVED_STATUSES].sort());
  });

  it('marks cancelled, rejected and returned terminal', () => {
    expect(lifecycle.isTerminal('cancelled')).toBe(true);
    expect(lifecycle.isTerminal('rejected')).toBe(true);
    expect(lifecycle.isTerminal('returned')).toBe(true);
    expect(lifecycle.isTerminal('pending')).toBe(false);
    expect(lifecycle.isTerminal('delivered')).toBe(false);
  });

  it('allows every matrix transition for each approved actor', () => {
    for (const transition of lifecycle.TRANSITIONS) {
      for (const actor of transition.actors) {
        const result = lifecycle.validateTransition({
          from: transition.from,
          to: transition.to,
          actor,
          ...baseContext,
        });
        expect(result, `${actor} ${transition.from} -> ${transition.to}`).toEqual({ ok: true });
      }
    }
  });

  it('rejects every pair that is not in the approved matrix', () => {
    for (const from of lifecycle.STATUSES) {
      for (const to of lifecycle.STATUSES) {
        if (from === to) continue;
        const inMatrix = lifecycle.TRANSITIONS.some((t) => t.from === from && t.to === to);
        if (inMatrix) continue;
        const result = lifecycle.validateTransition({ from, to, actor: 'admin', ...baseContext });
        expect(result.ok, `${from} -> ${to} must be rejected`).toBe(false);
        expect(result.code).toBe('invalid-transition');
      }
    }
  });

  it('rejects a customer performing admin-only transitions', () => {
    const result = lifecycle.validateTransition({
      from: 'pending',
      to: 'confirmed',
      actor: 'customer',
      ...baseContext,
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('permission-denied');
  });

  it('rejects unknown statuses and self transitions', () => {
    expect(
      lifecycle.validateTransition({ from: 'nope', to: 'confirmed', actor: 'admin' }).code
    ).toBe('invalid-status');
    expect(
      lifecycle.validateTransition({ from: 'pending', to: 'nope', actor: 'admin' }).code
    ).toBe('invalid-status');
    const self = lifecycle.validateTransition({
      from: 'pending',
      to: 'pending',
      actor: 'admin',
    });
    expect(self.ok).toBe(false);
    expect(self.code).toBe('invalid-transition');
  });

  it('rejects transitions from terminal statuses', () => {
    for (const terminal of ['cancelled', 'rejected', 'returned']) {
      const result = lifecycle.validateTransition({
        from: terminal,
        to: 'processing',
        actor: 'admin',
        ...baseContext,
      });
      expect(result.ok).toBe(false);
      expect(result.code).toBe('invalid-transition');
    }
  });

  it('requires a reason for rejection, failed delivery, retry and admin post-dispatch cancellation', () => {
    const requiring = lifecycle.TRANSITIONS.filter((t) => t.requiresReason);
    expect(requiring.length).toBeGreaterThan(0);
    for (const transition of requiring) {
      const withoutReason = lifecycle.validateTransition({
        from: transition.from,
        to: transition.to,
        actor: 'admin',
        ...baseContext,
        reason: '   ',
      });
      expect(withoutReason.ok, `${transition.from} -> ${transition.to} needs reason`).toBe(false);
      expect(withoutReason.code).toBe('reason-required');
    }
  });

  it('rejects reasons longer than 500 characters', () => {
    const result = lifecycle.validateTransition({
      ...baseContext,
      from: 'pending',
      to: 'rejected',
      actor: 'admin',
      reason: 'x'.repeat(501),
    });
    expect(result.code).toBe('reason-too-long');
  });

  it('does not allow completion while payment is unpaid', () => {
    const result = lifecycle.validateTransition({
      from: 'delivered',
      to: 'completed',
      actor: 'admin',
      reason: '',
      paymentStatus: 'unpaid',
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('payment-required');
  });

  it('does not allow completion when the collected amount differs from the total', () => {
    const result = lifecycle.validateTransition({
      from: 'delivered',
      to: 'completed',
      actor: 'admin',
      reason: '',
      paymentStatus: 'collected',
      paymentCollectedAmountMinor: 999,
      orderTotalMinor: 1000,
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('payment-amount-mismatch');
  });

  it('allows completion after verified collection with the exact total', () => {
    const result = lifecycle.validateTransition({
      from: 'delivered',
      to: 'completed',
      actor: 'admin',
      reason: '',
      paymentStatus: 'collected',
      paymentCollectedAmountMinor: 1000,
      orderTotalMinor: 1000,
    });
    expect(result).toEqual({ ok: true });
  });

  it('allows customer cancellation only before dispatch', () => {
    for (const status of ['pending', 'confirmed', 'processing']) {
      expect(lifecycle.canCustomerCancel(status), status).toBe(true);
    }
    for (const status of [
      'shipped',
      'out_for_delivery',
      'delivery_failed',
      'delivered',
      'completed',
      'cancelled',
      'rejected',
      'returned',
    ]) {
      expect(lifecycle.canCustomerCancel(status), status).toBe(false);
    }
  });

  it('lists admin options for a delivered order as completion only', () => {
    expect(lifecycle.getAllowedTransitions('delivered', 'admin').map((t) => t.to)).toEqual([
      'completed',
    ]);
  });

  it('lists no customer option after dispatch', () => {
    expect(lifecycle.getAllowedTransitions('shipped', 'customer')).toEqual([]);
  });
});
