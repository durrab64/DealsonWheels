import { describe, it, expect } from 'vitest';
import {
  toMillis,
  pktReturnDeadline,
  getReturnEligibility,
  validateReturnDraft,
  formatRefundAmount,
} from './returns';

// 2026-06-01 10:00 Pakistan time (UTC+5).
const DELIVERED_MS = Date.UTC(2026, 5, 1, 5, 0, 0);
// Exclusive deadline: 2026-06-09 00:00 PKT = 2026-06-08 19:00 UTC.
const EXPECTED_DEADLINE_MS = Date.UTC(2026, 5, 8, 19, 0, 0);

const deliveredOrder = (overrides = {}) => ({
  id: 'order-1',
  status: 'delivered',
  customerUid: 'cust-1',
  deliveredAt: { toMillis: () => DELIVERED_MS },
  items: [{ productId: 'prod-a', quantity: 3 }],
  ...overrides,
});

describe('toMillis', () => {
  it('accepts Timestamp-like values, Dates, numbers and null', () => {
    expect(toMillis({ toMillis: () => 5 })).toBe(5);
    expect(toMillis(new Date(10))).toBe(10);
    expect(toMillis(20)).toBe(20);
    expect(toMillis({ seconds: 1 })).toBe(1000);
    expect(toMillis(null)).toBeNull();
    expect(toMillis('nope')).toBeNull();
    expect(toMillis({ toMillis: () => { throw new Error('x'); } })).toBeNull();
  });
});

describe('pktReturnDeadline', () => {
  it('ends at the end of the 7th calendar day in Pakistan time', () => {
    expect(pktReturnDeadline(DELIVERED_MS)).toBe(EXPECTED_DEADLINE_MS);
  });

  it('handles a delivery near midnight PKT', () => {
    // 2026-06-01 23:30 PKT -> still ends 2026-06-09 00:00 PKT.
    const late = Date.UTC(2026, 5, 1, 18, 30, 0);
    expect(pktReturnDeadline(late)).toBe(EXPECTED_DEADLINE_MS);
  });

  it('returns null for an invalid timestamp', () => {
    expect(pktReturnDeadline(null)).toBeNull();
    expect(pktReturnDeadline('bad')).toBeNull();
  });
});

describe('getReturnEligibility', () => {
  it('accepts a delivered order inside the window', () => {
    const result = getReturnEligibility(deliveredOrder(), DELIVERED_MS + 1000);
    expect(result.eligible).toBe(true);
    expect(result.deadlineMs).toBe(EXPECTED_DEADLINE_MS);
  });

  it('accepts a completed order', () => {
    const result = getReturnEligibility(
      deliveredOrder({ status: 'completed' }),
      DELIVERED_MS + 1000
    );
    expect(result.eligible).toBe(true);
  });

  it('accepts the millisecond before the deadline and rejects the deadline itself', () => {
    expect(
      getReturnEligibility(deliveredOrder(), EXPECTED_DEADLINE_MS - 1).eligible
    ).toBe(true);
    expect(
      getReturnEligibility(deliveredOrder(), EXPECTED_DEADLINE_MS).eligible
    ).toBe(false);
    expect(
      getReturnEligibility(deliveredOrder(), EXPECTED_DEADLINE_MS + 1).reason
    ).toBe('return-window-expired');
  });

  it('rejects ineligible order states', () => {
    expect(getReturnEligibility(null).reason).toBe('missing-order');
    expect(
      getReturnEligibility(deliveredOrder({ status: 'shipped' })).reason
    ).toBe('order-not-delivered');
    expect(
      getReturnEligibility(deliveredOrder({ deliveredAt: undefined })).reason
    ).toBe('missing-delivery-timestamp');
    expect(
      getReturnEligibility(deliveredOrder({ deliveredAt: 'not-a-time' })).reason
    ).toBe('missing-delivery-timestamp');
  });
});

describe('formatRefundAmount', () => {
  it('formats valid paisa amounts', () => {
    expect(formatRefundAmount(29999)).toBe('Rs 299.99');
    expect(formatRefundAmount(0)).toBe('Rs 0');
  });

  it('never invents an amount for malformed values', () => {
    for (const bad of [undefined, null, 10.5, '100', NaN, Infinity, -1]) {
      expect(formatRefundAmount(bad)).toBe('Amount unavailable');
    }
  });
});

describe('validateReturnDraft', () => {
  const item = { productId: 'prod-a', quantity: 3 };
  const valid = {
    item,
    quantity: 2,
    reason: 'damaged',
    resolutionPreference: 'refund',
    remainingQuantity: 3,
  };

  it('accepts a valid draft', () => {
    expect(validateReturnDraft(valid)).toBeNull();
  });

  it('rejects unknown reasons and resolutions', () => {
    expect(validateReturnDraft({ ...valid, reason: 'changed-mind' })).toMatch(/reason/i);
    expect(validateReturnDraft({ ...valid, resolutionPreference: 'store-credit' })).toMatch(/refund or replacement/i);
  });

  it('rejects invalid quantities', () => {
    expect(validateReturnDraft({ ...valid, quantity: 0 })).toMatch(/at least 1/i);
    expect(validateReturnDraft({ ...valid, quantity: 4 })).toMatch(/ordered quantity/i);
    expect(validateReturnDraft({ ...valid, quantity: 3, remainingQuantity: 1 })).toMatch(/Only 1 unit/i);
  });

  it('rejects a missing item', () => {
    expect(validateReturnDraft({ ...valid, item: null })).toMatch(/choose an item/i);
  });
});
