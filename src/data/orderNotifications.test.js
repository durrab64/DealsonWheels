import { describe, it, expect } from 'vitest';
import { deriveNotifications, toMillis } from './orderNotifications';

const ts = (ms) => ({ toMillis: () => ms });

const order = (overrides = {}) => ({
  id: 'order-1',
  orderId: 'ORD-001',
  status: 'pending',
  paymentStatus: 'unpaid',
  statusHistory: [],
  ...overrides,
});

describe('toMillis', () => {
  it('supports Timestamp-like, Date, number and null values', () => {
    expect(toMillis(ts(1000))).toBe(1000);
    expect(toMillis(new Date(2000))).toBe(2000);
    expect(toMillis(3000)).toBe(3000);
    expect(toMillis({ seconds: 4 })).toBe(4000);
    expect(toMillis(null)).toBeNull();
    expect(toMillis({})).toBeNull();
    expect(toMillis({ toMillis: () => { throw new Error('x'); } })).toBeNull();
  });
});

describe('deriveNotifications', () => {
  it('derives one notification per supported status event', () => {
    const o = order({
      statusHistory: [
        { status: 'pending', at: ts(1000) },
        { status: 'confirmed', at: ts(2000) },
        { status: 'shipped', at: ts(3000) },
        { status: 'out_for_delivery', at: ts(4000) },
        { status: 'delivered', at: ts(5000) },
        { status: 'completed', at: ts(6000) },
      ],
    });
    const result = deriveNotifications([o]);
    expect(result.map((n) => n.type)).toEqual([
      'order_completed',
      'order_delivered',
      'out_for_delivery',
      'order_dispatched',
      'order_confirmed',
      'order_placed',
    ]);
  });

  it('describes rejection with the stored reason', () => {
    const [n] = deriveNotifications([
      order({ statusHistory: [{ status: 'rejected', at: ts(1), reason: 'Unreachable' }] }),
    ]);
    expect(n.type).toBe('order_rejected');
    expect(n.message).toMatch(/Unreachable/);
  });

    it('distinguishes customer and admin cancellations', () => {
    const [customerCancel] = deriveNotifications([
      order({ statusHistory: [{ status: 'cancelled', at: ts(1), actorRole: 'customer' }] }),
    ]);
    expect(customerCancel.message).toMatch(/You cancelled/);

    const [adminCancel] = deriveNotifications([
      order({
        statusHistory: [{ status: 'cancelled', at: ts(2), actorRole: 'admin', reason: 'Refused delivery' }],
      }),
    ]);
    expect(adminCancel.message).toMatch(/cancelled by the shop/);
    expect(adminCancel.message).toMatch(/Refused delivery/);
  });

  it('uses neutral wording when the cancellation actor is unknown', () => {
    const [missing] = deriveNotifications([
      order({ statusHistory: [{ status: 'cancelled', at: ts(1) }] }),
    ]);
    expect(missing.message).toMatch(/was cancelled/);
    expect(missing.message).not.toMatch(/You cancelled|cancelled by the shop/);

    const [unrecognized] = deriveNotifications([
      order({ statusHistory: [{ status: 'cancelled', at: ts(1), actorRole: 'robot' }] }),
    ]);
    expect(unrecognized.message).not.toMatch(/You cancelled|cancelled by the shop/);
  });

  it('describes delivery failure with reason', () => {
    const [n] = deriveNotifications([
      order({ statusHistory: [{ status: 'delivery_failed', at: ts(1), reason: 'Nobody home' }] }),
    ]);
    expect(n.type).toBe('delivery_failed');
    expect(n.message).toMatch(/Nobody home/);
  });

  it('derives a COD collection event from payment fields', () => {
    const [n] = deriveNotifications([
      order({
        paymentStatus: 'collected',
        paymentCollectedAt: ts(9000),
        paymentCollectedAmountMinor: 29999,
      }),
    ]);
    expect(n.type).toBe('cod_collected');
    expect(n.message).toMatch(/Rs 299\.99/);
    expect(n.atMillis).toBe(9000);
  });

  it('handles COD collection without a recorded amount', () => {
    const [n] = deriveNotifications([
      order({ paymentStatus: 'collected', paymentCollectedAt: ts(1) }),
    ]);
    expect(n.message).toMatch(/COD payment received/);
    expect(n.message).not.toMatch(/Rs/);
  });

  it('ignores unknown statuses and malformed orders', () => {
    const result = deriveNotifications([
      order({ statusHistory: [{ status: 'teleported', at: ts(1) }] }),
      null,
      {},
    ]);
    expect(result).toEqual([]);
  });

  it('produces deterministic unique IDs', () => {
    const orders = [
      order({
        statusHistory: [
          { status: 'pending', at: ts(1) },
          { status: 'confirmed', at: ts(2) },
        ],
        paymentStatus: 'collected',
        paymentCollectedAt: ts(3),
        paymentCollectedAmountMinor: 100,
      }),
    ];
    const a = deriveNotifications(orders);
    const b = deriveNotifications(orders);
    expect(a.map((n) => n.id)).toEqual(b.map((n) => n.id));
    expect(new Set(a.map((n) => n.id)).size).toBe(a.length);
    expect(a).toHaveLength(3);
  });

  it('sorts newest first and puts undated events last', () => {
    const result = deriveNotifications([
      order({
        statusHistory: [
          { status: 'pending' }, // no timestamp
          { status: 'confirmed', at: ts(2000) },
        ],
      }),
    ]);
    expect(result[0].atMillis).toBe(2000);
    expect(result[1].atMillis).toBeNull();
  });

  describe('durable return/refund history', () => {
    const historyCase = () => ({
      id: 'case-1',
      orderId: 'order-1',
      productName: 'Wheel A',
      status: 'resolved',
      resolution: { type: 'refund_due' },
    });

    const caseHistory = ['requested', 'approved', 'received', 'inspected', 'resolved']
      .map((toStatus, i) => ({
        id: `e${i}`,
        action: toStatus === 'requested' ? 'pending' : toStatus,
        fromStatus: i === 0 ? 'none' : ['requested', 'approved', 'received', 'inspected'][i - 1],
        toStatus,
        at: ts(1000 + i),
      }));

    it('keeps every case transition after later transitions', () => {
      const result = deriveNotifications([], {
        returnCases: [historyCase()],
        caseHistoryByCase: { 'case-1': caseHistory },
      });
      expect(result).toHaveLength(5);
      expect(result.map((n) => n.id).sort()).toEqual(
        ['case-1:history:e0', 'case-1:history:e1', 'case-1:history:e2', 'case-1:history:e3', 'case-1:history:e4']
      );
      // Newest first
      expect(result[0].id).toBe('case-1:history:e4');
      expect(result.some((n) => /approved/i.test(n.message))).toBe(true);
      expect(result.some((n) => /received/i.test(n.message))).toBe(true);
    });

    it('derives the full refund sequence from refund history', () => {
      const refundHistory = ['pending', 'paid', 'verified'].map((toStatus, i) => ({
        id: `r${i}`,
        action: toStatus,
        fromStatus: i === 0 ? 'none' : ['pending', 'paid'][i - 1],
        toStatus,
        at: ts(2000 + i),
      }));
      const result = deriveNotifications([], {
        returnCases: [historyCase()],
        caseHistoryByCase: { 'case-1': caseHistory },
        refundsByCase: { 'case-1': { status: 'verified', approvedAmountMinor: 29999 } },
        refundHistoryByCase: { 'case-1': refundHistory },
      });
      const refunds = result.filter((n) => n.id.startsWith('case-1:refund-history:'));
      expect(refunds).toHaveLength(3);
      expect(refunds.map((n) => n.id).sort()).toEqual(
        ['case-1:refund-history:r0', 'case-1:refund-history:r1', 'case-1:refund-history:r2']
      );
      expect(refunds.some((n) => /not been sent/i.test(n.message))).toBe(true);
      expect(refunds.some((n) => /receipt is not yet confirmed/i.test(n.message))).toBe(true);
      expect(refunds.some((n) => /receipt was confirmed/i.test(n.message))).toBe(true);
      // No bank/wallet details in any message.
      const text = result.map((n) => n.message).join(' ');
      expect(text).not.toMatch(/bank_transfer|mobile_wallet|\*\*\*\*/);
    });

    it('keeps the failed refund path', () => {
      const result = deriveNotifications([], {
        returnCases: [historyCase()],
        caseHistoryByCase: { 'case-1': caseHistory },
        refundsByCase: { 'case-1': { status: 'failed' } },
        refundHistoryByCase: {
          'case-1': [
            { id: 'f0', action: 'pending', toStatus: 'pending', at: ts(1) },
            { id: 'f1', action: 'failed', toStatus: 'failed', at: ts(2) },
          ],
        },
      });
      const refunds = result.filter((n) => n.id.startsWith('case-1:refund-history:'));
      expect(refunds).toHaveLength(2);
      expect(refunds.some((n) => /failed/i.test(n.message))).toBe(true);
    });

    it('is deterministic across reloads with no duplicates', () => {
      const extras = {
        returnCases: [historyCase()],
        refundsByCase: { 'case-1': { status: 'verified', approvedAmountMinor: 100 } },
        caseHistoryByCase: { 'case-1': caseHistory },
        refundHistoryByCase: {
          'case-1': [{ id: 'r0', action: 'verified', toStatus: 'verified', at: ts(5) }],
        },
      };
      const a = deriveNotifications([], extras);
      const b = deriveNotifications([], extras);
      expect(a.map((n) => n.id)).toEqual(b.map((n) => n.id));
      expect(new Set(a.map((n) => n.id)).size).toBe(a.length);
      // History suppresses the status-based fallback (no duplicates).
      expect(a.some((n) => n.id === 'case-1:case:resolved')).toBe(false);
      expect(a.some((n) => n.id === 'case-1:refund:verified')).toBe(false);
    });

    it('maps a legacy status read mark to exactly one history event', () => {
      const result = deriveNotifications([], {
        returnCases: [historyCase()],
        caseHistoryByCase: { 'case-1': caseHistory },
      });
      const resolved = result.filter((n) => n.legacyId === 'case-1:case:resolved');
      expect(resolved).toHaveLength(1);
      expect(resolved[0].id).toBe('case-1:history:e4');
      for (const status of ['approved', 'received', 'inspected', 'resolved']) {
        expect(result.filter((n) => n.legacyId === `case-1:case:${status}`)).toHaveLength(1);
      }
    });

    it('does not attach a legacy alias when a status repeats', () => {
      const repeated = [
        { id: 'x1', action: 'failed', toStatus: 'failed', at: ts(1) },
        { id: 'x2', action: 'failed', toStatus: 'failed', at: ts(2) },
      ];
      const result = deriveNotifications([], {
        returnCases: [historyCase()],
        caseHistoryByCase: { 'case-1': caseHistory },
        refundsByCase: { 'case-1': { status: 'failed' } },
        refundHistoryByCase: { 'case-1': repeated },
      });
      expect(result.every((n) => n.legacyId !== 'case-1:refund:failed')).toBe(true);
    });

    it('falls back to the current status for legacy records without history', () => {
      const result = deriveNotifications([], {
        returnCases: [{ ...historyCase(), status: 'approved' }],
        refundsByCase: { 'case-1': { status: 'paid', approvedAmountMinor: 100 } },
      });
      expect(result.map((n) => n.id).sort()).toEqual([
        'case-1:case:approved',
        'case-1:refund:paid',
      ]);
    });
  });

  it('does not mutate the input orders', () => {
    const o = order({ statusHistory: [{ status: 'pending', at: ts(1) }] });
    const snapshot = JSON.stringify(o);
    deriveNotifications([o]);
    expect(JSON.stringify(o)).toBe(snapshot);
  });

  it('returns an empty array for invalid input', () => {
    expect(deriveNotifications(null)).toEqual([]);
    expect(deriveNotifications(undefined)).toEqual([]);
    expect(deriveNotifications('nope')).toEqual([]);
  });
});
