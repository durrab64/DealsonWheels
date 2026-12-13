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
