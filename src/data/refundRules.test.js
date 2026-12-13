// @vitest-environment node
/**
 * P3-CP5.4.1 - Manual refund tracking rules, tested against the REAL
 * `firestore.rules` in the Firestore emulator (no mocks).
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { Timestamp, serverTimestamp } from 'firebase/firestore';

const PROJECT_ID = 'demo-test';
const EMULATOR_HOST = 'localhost';
const EMULATOR_PORT = 8080;
const EMULATOR_URL = `http://${EMULATOR_HOST}:${EMULATOR_PORT}`;

let emulatorsReady = false;
const probeEmulator = async () => {
  try { await fetch(EMULATOR_URL, { signal: AbortSignal.timeout(2000) }); return true; } catch { return false; }
};

const emulatorTest = (name, fn, timeout = 20000) =>
  it(name, async (ctx) => {
    if (!emulatorsReady) { ctx.skip(); return; }
    await fn();
  }, timeout);

const RULES = readFileSync('firestore.rules', 'utf8');

let testEnv;

const ORDER_TOTAL = 89997;
const ITEM = {
  productId: 'prod-a', productName: 'Product A', quantity: 3,
  unitPriceMinor: 29999, currency: 'PKR', lineTotalMinor: 89997,
};
const CASE_ID = 'case-1';

const adminDb = () => testEnv.authenticatedContext('admin-1', { admin: true }).firestore();
const customerDb = (uid = 'cust-1') => testEnv.authenticatedContext(uid).firestore();

const seedOrder = async () => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().collection('orders').doc('order-1').set({
      orderId: 'ORD-1', customerUid: 'cust-1', status: 'completed',
      paymentStatus: 'collected', paymentCollectedAmountMinor: ORDER_TOTAL,
      paymentMethod: 'cod', subtotalMinor: ORDER_TOTAL, deliveryFeeMinor: 0,
      totalMinor: ORDER_TOTAL, items: [ITEM], createdAt: new Date(),
    });
  });
};

const seedCase = async ({ status = 'resolved', resolutionType = 'refund_due' } = {}) => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.collection('returnRequests').doc(CASE_ID).set({
      schema: 'dealsonwheels.return-request', version: 1,
      orderId: 'order-1', customerUid: 'cust-1', productId: 'prod-a',
      productName: ITEM.productName, unitPriceMinor: ITEM.unitPriceMinor,
      quantity: 3, reason: 'damaged', description: '',
      resolutionPreference: 'refund', status,
      requestedAt: Timestamp.fromDate(new Date()),
      deliveredAt: Timestamp.fromDate(new Date()),
      windowEndsAt: Timestamp.fromDate(new Date(Date.now() + 86400000)),
      lockId: 'order-1_prod-a', orderItem: ITEM,
      ...(status === 'resolved'
        ? { resolution: { type: resolutionType, notes: '', resolvedBy: 'admin-1', resolvedAt: Timestamp.fromDate(new Date()) } }
        : {}),
      ...(status === 'inspected' || status === 'resolved'
        ? { inspection: { quantityReceived: 2, condition: 'ok', notes: '', resellable: false, inspectedBy: 'admin-1', inspectedAt: Timestamp.fromDate(new Date()) } }
        : {}),
    });
  });
};

const refundFields = (eventId) => ({
  schema: 'dealsonwheels.refund',
  version: 1,
  orderId: 'order-1',
  caseId: CASE_ID,
  customerUid: 'cust-1',
  productId: 'prod-a',
  quantity: 2,
  unitPriceMinor: ITEM.unitPriceMinor,
  lineTotalMinor: 2 * ITEM.unitPriceMinor,
  eligibleAmountMinor: 2 * ITEM.unitPriceMinor,
  deliveryFeeRefundMinor: 0,
  approvedAmountMinor: 2 * ITEM.unitPriceMinor,
  status: 'pending',
  createdAt: serverTimestamp(),
  createdBy: 'admin-1',
  adminReason: 'Approved refund',
  updatedAt: serverTimestamp(),
  lastEventId: eventId,
});

const createRefund = (db, { refundId = CASE_ID, eventId = 'ev-create', overrides = {}, eventOverrides = {} } = {}) => {
  const batch = db.batch();
  const historyRef = db
    .collection('returnRequests').doc(CASE_ID)
    .collection('refunds').doc(refundId)
    .collection('history').doc(eventId);
  batch.set(
    db.collection('returnRequests').doc(CASE_ID).collection('refunds').doc(refundId),
    { ...refundFields(eventId), ...overrides }
  );
  batch.set(historyRef, {
    fromStatus: 'none', toStatus: 'pending', by: 'admin-1',
    at: serverTimestamp(), reason: 'Approved refund', action: 'pending',
    ...eventOverrides,
  });
  return batch;
};

const transition = (db, {
  refundId = CASE_ID,
  fromStatus,
  toStatus,
  eventId = `ev-${Math.random().toString(36).slice(2)}`,
  fields = {},
  eventOverrides = {},
}) => {
  const batch = db.batch();
  const refundRef = db.collection('returnRequests').doc(CASE_ID).collection('refunds').doc(refundId);
  batch.update(refundRef, {
    status: toStatus, adminReason: 'Admin reason', updatedAt: serverTimestamp(),
    lastEventId: eventId, ...fields,
  });
  batch.set(refundRef.collection('history').doc(eventId), {
    fromStatus, toStatus, by: 'admin-1', at: serverTimestamp(),
    reason: 'Admin reason', action: toStatus, ...eventOverrides,
  });
  return batch;
};

beforeAll(async () => {
  emulatorsReady = await probeEmulator();
  if (!emulatorsReady) return;
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { host: EMULATOR_HOST, port: EMULATOR_PORT, rules: RULES },
  });
}, 30000);

afterAll(async () => {
  if (testEnv) await testEnv.cleanup();
});

beforeEach(async () => {
  if (!emulatorsReady) return;
  await testEnv.clearFirestore();
  await seedOrder();
  await seedCase();
});

describe('P3-CP5.4.1 refund rules', () => {
  emulatorTest('customer cannot create, update or delete a refund', async () => {
    const db = customerDb();
    await assertFails(createRefund(db).commit());
    await assertFails(
      db.collection('returnRequests').doc(CASE_ID).collection('refunds').doc(CASE_ID)
        .set({ status: 'verified' })
    );
    await assertFails(
      db.collection('returnRequests').doc(CASE_ID).collection('refunds').doc(CASE_ID).delete()
    );
  });

  emulatorTest('customer reads own refund but not another customer', async () => {
    await assertSucceeds(createRefund(adminDb()).commit());
    await assertSucceeds(customerDb('cust-1').collection('returnRequests').doc(CASE_ID).collection('refunds').doc(CASE_ID).get());
    await assertFails(customerDb('cust-2').collection('returnRequests').doc(CASE_ID).collection('refunds').doc(CASE_ID).get());
    await assertSucceeds(adminDb().collection('returnRequests').doc(CASE_ID).collection('refunds').doc(CASE_ID).get());
  });

  emulatorTest('a non-resolved case cannot receive a refund', async () => {
    await seedCase({ status: 'inspected' });
    await assertFails(createRefund(adminDb()).commit());
  });

  emulatorTest('a rejected case cannot receive a refund', async () => {
    await seedCase({ status: 'rejected' });
    await assertFails(createRefund(adminDb()).commit());
  });

  emulatorTest('a case resolved with a non-refund outcome cannot receive a refund', async () => {
    await seedCase({ resolutionType: 'replacement_pending' });
    await assertFails(createRefund(adminDb()).commit());
  });

  emulatorTest('amount above the inspected value is rejected', async () => {
    await assertFails(createRefund(adminDb(), {
      overrides: { approvedAmountMinor: 2 * ITEM.unitPriceMinor + 1 },
    }).commit());
  });

  emulatorTest('amount above the order total is rejected', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('orders').doc('order-1').update({ totalMinor: 1000 });
    });
    await assertFails(createRefund(adminDb()).commit());
  });

  emulatorTest('a delivery fee refund is rejected while OD-3 is open', async () => {
    await assertFails(createRefund(adminDb(), {
      overrides: { deliveryFeeRefundMinor: 5000 },
    }).commit());
  });

  emulatorTest('duplicate refund records are prevented', async () => {
    await assertSucceeds(createRefund(adminDb()).commit());
    await assertFails(createRefund(adminDb(), { eventId: 'ev-create-2' }).commit());
  });

  emulatorTest('concurrent duplicate creation: exactly one succeeds', async () => {
    const [a, b] = await Promise.allSettled([
      createRefund(adminDb(), { eventId: 'ev-a' }).commit(),
      createRefund(adminDb(), { eventId: 'ev-b' }).commit(),
    ]);
    expect([a, b].filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  emulatorTest('valid pending -> paid -> verified sequence', async () => {
    await assertSucceeds(createRefund(adminDb()).commit());
    await assertSucceeds(transition(adminDb(), {
      fromStatus: 'pending', toStatus: 'paid',
      fields: {
        method: 'bank_transfer', referenceMasked: '****1234',
        paidAt: serverTimestamp(), paidBy: 'admin-1',
      },
    }).commit());
    await assertSucceeds(transition(adminDb(), {
      fromStatus: 'paid', toStatus: 'verified',
      fields: { verifiedAt: serverTimestamp(), verifiedBy: 'admin-1' },
    }).commit());
  });

  emulatorTest('valid failure paths', async () => {
    await assertSucceeds(createRefund(adminDb()).commit());
    await assertSucceeds(transition(adminDb(), { fromStatus: 'pending', toStatus: 'failed' }).commit());

    // paid -> failed on a fresh case
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('returnRequests').doc(CASE_ID).collection('refunds').doc(CASE_ID).delete();
      const hist = await ctx.firestore().collection('returnRequests').doc(CASE_ID).collection('refunds').doc(CASE_ID).collection('history').get();
      for (const d of hist.docs) await d.ref.delete();
    });
    await assertSucceeds(createRefund(adminDb(), { eventId: 'ev-2' }).commit());
    await assertSucceeds(transition(adminDb(), {
      fromStatus: 'pending', toStatus: 'paid',
      fields: { method: 'mobile_wallet', referenceMasked: '****9', paidAt: serverTimestamp(), paidBy: 'admin-1' },
    }).commit());
    await assertSucceeds(transition(adminDb(), { fromStatus: 'paid', toStatus: 'failed' }).commit());
  });

  emulatorTest('invalid transitions are rejected', async () => {
    await assertSucceeds(createRefund(adminDb()).commit());
    await assertFails(transition(adminDb(), {
      fromStatus: 'pending', toStatus: 'verified',
      fields: { verifiedAt: serverTimestamp(), verifiedBy: 'admin-1' },
    }).commit());
    await assertFails(transition(adminDb(), { fromStatus: 'pending', toStatus: 'pending' }).commit());
  });

  emulatorTest('paid requires a method and a masked reference', async () => {
    await assertSucceeds(createRefund(adminDb()).commit());
    await assertFails(transition(adminDb(), {
      fromStatus: 'pending', toStatus: 'paid',
      fields: { method: 'bank_transfer', paidAt: serverTimestamp(), paidBy: 'admin-1' },
    }).commit());
    await assertFails(transition(adminDb(), {
      fromStatus: 'pending', toStatus: 'paid',
      fields: { referenceMasked: '****1', paidAt: serverTimestamp(), paidBy: 'admin-1' },
    }).commit());
  });

  emulatorTest('an audit event that does not match the parent is rejected', async () => {
    await assertSucceeds(createRefund(adminDb()).commit());
    // Reason mismatch.
    await assertFails(transition(adminDb(), {
      fromStatus: 'pending', toStatus: 'paid',
      fields: {
        method: 'bank_transfer', referenceMasked: '****1',
        paidAt: serverTimestamp(), paidBy: 'admin-1',
      },
      eventOverrides: { reason: 'Different reason' },
    }).commit());
    // Wrong fromStatus.
    await assertFails(transition(adminDb(), {
      fromStatus: 'paid', toStatus: 'paid',
      fields: {
        method: 'bank_transfer', referenceMasked: '****1',
        paidAt: serverTimestamp(), paidBy: 'admin-1',
      },
    }).commit());
  });

  emulatorTest('standalone history events are rejected', async () => {
    await assertSucceeds(createRefund(adminDb()).commit());
    const db = adminDb();
    await assertFails(
      db.collection('returnRequests').doc(CASE_ID).collection('refunds').doc(CASE_ID)
        .collection('history').doc('ev-standalone').set({
          fromStatus: 'pending', toStatus: 'paid', by: 'admin-1',
          at: serverTimestamp(), reason: 'Admin reason', action: 'paid',
        })
    );
  });

  emulatorTest('history is append-only', async () => {
    await assertSucceeds(createRefund(adminDb()).commit());
    const eventRef = adminDb().collection('returnRequests').doc(CASE_ID)
      .collection('refunds').doc(CASE_ID).collection('history').doc('ev-create');
    await assertFails(eventRef.update({ reason: 'tampered' }));
    await assertFails(eventRef.delete());
    await assertFails(customerDb().collection('returnRequests').doc(CASE_ID)
      .collection('refunds').doc(CASE_ID).collection('history').doc('ev-create').update({ reason: 'tampered' }));
  });

  emulatorTest('financial fields are immutable after creation', async () => {
    await assertSucceeds(createRefund(adminDb()).commit());
    const refundRef = adminDb().collection('returnRequests').doc(CASE_ID)
      .collection('refunds').doc(CASE_ID);
    await assertFails(refundRef.update({ approvedAmountMinor: 1 }));
    await assertFails(refundRef.update({ deliveryFeeRefundMinor: 5000 }));
    await assertFails(refundRef.update({ quantity: 1 }));
    await assertFails(refundRef.update({ customerUid: 'cust-2' }));
  });

  emulatorTest('quantity must equal the inspected quantity', async () => {
    await assertFails(createRefund(adminDb(), {
      overrides: { quantity: 1, lineTotalMinor: ITEM.unitPriceMinor, eligibleAmountMinor: ITEM.unitPriceMinor, approvedAmountMinor: ITEM.unitPriceMinor },
    }).commit());
  });

  emulatorTest('refund history is not readable by another customer', async () => {
    await assertSucceeds(createRefund(adminDb()).commit());
    const historyPath = (db) => db.collection('returnRequests').doc(CASE_ID)
      .collection('refunds').doc(CASE_ID).collection('history').doc('ev-create');
    await assertFails(historyPath(customerDb('cust-2')).get());
    await assertSucceeds(historyPath(customerDb('cust-1')).get());
  });

  emulatorTest('the original order and COD records remain unchanged', async () => {
    let before;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      before = (await ctx.firestore().collection('orders').doc('order-1').get()).data();
    });
    await assertSucceeds(createRefund(adminDb()).commit());
    await assertSucceeds(transition(adminDb(), {
      fromStatus: 'pending', toStatus: 'paid',
      fields: {
        method: 'bank_transfer', referenceMasked: '****1234',
        paidAt: serverTimestamp(), paidBy: 'admin-1',
      },
    }).commit());

    let after;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      after = (await ctx.firestore().collection('orders').doc('order-1').get()).data();
    });
    expect(after.paymentStatus).toBe(before.paymentStatus);
    expect(after.paymentCollectedAmountMinor).toBe(before.paymentCollectedAmountMinor);
    expect(after.totalMinor).toBe(before.totalMinor);
    expect(after.status).toBe(before.status);
  });
});
