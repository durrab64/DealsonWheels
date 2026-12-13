// @vitest-environment node
/**
 * P3-CP5.2 - Return request intake rules, tested against the REAL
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
const DAY_MS = 24 * 60 * 60 * 1000;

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

const ITEM_A = {
  productId: 'prod-a',
  productName: 'Product A',
  quantity: 3,
  unitPriceMinor: 29999,
  currency: 'PKR',
  lineTotalMinor: 89997,
};
const ITEM_B = {
  productId: 'prod-b',
  productName: 'Product B',
  quantity: 2,
  unitPriceMinor: 19999,
  currency: 'PKR',
  lineTotalMinor: 39998,
};

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
const deadlineFor = (deliveredMs) => {
  const local = deliveredMs + PKT_OFFSET_MS;
  const dayStart = local - (local % DAY_MS);
  return dayStart + 8 * DAY_MS;
};

const baseOrder = (overrides = {}) => ({
  orderId: 'ORD-1',
  customerUid: 'cust-1',
  status: 'delivered',
  paymentStatus: 'unpaid',
  paymentMethod: 'cod',
  subtotalMinor: 89997,
  deliveryFeeMinor: 0,
  totalMinor: 89997,
  createdAt: new Date(),
  items: [ITEM_A],
  ...overrides,
});

const seedOrder = async (id, data) => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().collection('orders').doc(id).set({
      ...baseOrder(),
      ...data,
      id,
    });
  });
};

const customerDb = (uid = 'cust-1') => testEnv.authenticatedContext(uid).firestore();
const adminDb = () => testEnv.authenticatedContext('admin-1', { admin: true }).firestore();

/**
 * Batch that creates a case and writes its item lock together, exactly as
 * `submitReturnRequest` does.
 */
const requestBatch = (db, {
  orderId,
  orderItem,
  quantity = 1,
  caseId = `case-${Math.random().toString(36).slice(2)}`,
  reason = 'damaged',
  resolution = 'refund',
  deliveredAt,
  customerUid = 'cust-1',
  lockRemaining,
  lockActiveCaseId,
}) => {
  const batch = db.batch();
  const lockId = `${orderId}_${orderItem.productId}`;
  const deadline = new Date(deadlineFor(deliveredAt.toMillis()));

  batch.set(db.collection('returnRequests').doc(caseId), {
    schema: 'dealsonwheels.return-request',
    version: 1,
    orderId,
    customerUid,
    productId: orderItem.productId,
    productName: orderItem.productName,
    unitPriceMinor: orderItem.unitPriceMinor,
    quantity,
    reason,
    description: '',
    resolutionPreference: resolution,
    status: 'requested',
    requestedAt: serverTimestamp(),
    deliveredAt,
    windowEndsAt: Timestamp.fromDate(deadline),
    lockId,
    orderItem,
  });

  if (lockActiveCaseId === undefined) {
    // First request: create the lock.
    batch.set(db.collection('returnItemLocks').doc(lockId), {
      schema: 'dealsonwheels.return-item-lock',
      version: 1,
      orderId,
      productId: orderItem.productId,
      customerUid,
      orderedQuantity: orderItem.quantity,
      remainingQuantity: lockRemaining ?? orderItem.quantity,
      activeCaseId: caseId,
      updatedAt: serverTimestamp(),
    });
  } else if (lockActiveCaseId === null) {
    // Later request: update the cleared lock.
    batch.update(db.collection('returnItemLocks').doc(lockId), {
      activeCaseId: caseId,
      updatedAt: serverTimestamp(),
    });
  }
  return batch;
};

/**
 * Admin transition batch: case update + exactly one history event
 * (+ optional lock update), as the admin UI writes it.
 */
const adminTransitionBatch = (db, {
  caseId = 'case-1',
  fromStatus,
  toStatus,
  reason = '',
  extraCaseFields = {},
  lockUpdate = null,
  action = null,
}) => {
  const batch = db.batch();
  const caseRef = db.collection('returnRequests').doc(caseId);
  const historyRef = caseRef.collection('history').doc(`ev-${Math.random().toString(36).slice(2)}`);

  batch.update(caseRef, {
    status: toStatus,
    adminUid: 'admin-1',
    adminReason: reason,
    lastEventId: historyRef.id,
    updatedAt: serverTimestamp(),
    ...extraCaseFields,
  });
  batch.set(historyRef, {
    fromStatus,
    toStatus,
    by: 'admin-1',
    at: serverTimestamp(),
    reason,
    action: action || toStatus,
  });
  if (lockUpdate) {
    batch.update(db.collection('returnItemLocks').doc('order-1_prod-a'), {
      ...lockUpdate,
      updatedAt: serverTimestamp(),
    });
  }
  return batch;
};

/** Seed a case in a given state directly (rules bypassed). */
const seedCase = async ({ caseId = 'case-1', status = 'received', lockRemaining = 3, inspection = null }) => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.collection('returnRequests').doc(caseId).set({
      schema: 'dealsonwheels.return-request',
      version: 1,
      orderId: 'order-1',
      customerUid: 'cust-1',
      productId: 'prod-a',
      productName: ITEM_A.productName,
      unitPriceMinor: ITEM_A.unitPriceMinor,
      quantity: 3,
      reason: 'damaged',
      description: '',
      resolutionPreference: 'refund',
      status,
      requestedAt: Timestamp.fromDate(new Date()),
      deliveredAt,
      windowEndsAt: Timestamp.fromDate(new Date(deadlineFor(deliveredAt.toMillis()))),
      lockId: 'order-1_prod-a',
      orderItem: ITEM_A,
      ...(inspection ? { inspection } : {}),
    });
    await db.collection('returnItemLocks').doc('order-1_prod-a').set({
      schema: 'dealsonwheels.return-item-lock',
      version: 1,
      orderId: 'order-1',
      productId: 'prod-a',
      customerUid: 'cust-1',
      orderedQuantity: 3,
      remainingQuantity: lockRemaining,
      activeCaseId: caseId,
      updatedAt: Timestamp.fromDate(new Date(0)),
    });
  });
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

let deliveredAt;

beforeEach(async () => {
  if (!emulatorsReady) return;
  await testEnv.clearFirestore();
  deliveredAt = Timestamp.fromDate(new Date());
  await seedOrder('order-1', { deliveredAt });
  await seedOrder('order-2', { customerUid: 'cust-2', deliveredAt });
  await seedOrder('order-3', { status: 'shipped', deliveredAt });
  await seedOrder('order-4', {}); // no deliveredAt
  await seedOrder('order-5', {
    deliveredAt: Timestamp.fromDate(new Date(Date.now() - 10 * DAY_MS)),
  });
  await seedOrder('order-6', { items: [ITEM_A, ITEM_B], deliveredAt });
});

describe('P3-CP5.2 return request rules', () => {
  emulatorTest('unauthenticated access is denied', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(db.collection('returnRequests').doc('x').get());
    await assertFails(db.collection('returnItemLocks').doc('x').get());
  });

  emulatorTest('a customer cannot read another customer case', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('returnRequests').doc('other').set({
        customerUid: 'cust-1', orderId: 'order-1', status: 'requested',
      });
    });
    await assertFails(customerDb('cust-2').collection('returnRequests').doc('other').get());
    await assertSucceeds(customerDb('cust-1').collection('returnRequests').doc('other').get());
  });

  emulatorTest('an owner can create a valid request with its lock', async () => {
    const batch = requestBatch(customerDb(), {
      orderId: 'order-1', orderItem: ITEM_A, deliveredAt,
    });
    await assertSucceeds(batch.commit());
  });

  emulatorTest('a customer cannot create a request for another customer order', async () => {
    const batch = requestBatch(customerDb('cust-2'), {
      orderId: 'order-1', orderItem: ITEM_A, deliveredAt, customerUid: 'cust-1',
    });
    await assertFails(batch.commit());
  });

  emulatorTest('an ineligible order status is rejected', async () => {
    await seedOrder('shipped-1', { status: 'shipped', deliveredAt });
    const batch = requestBatch(customerDb(), {
      orderId: 'shipped-1', orderItem: ITEM_A, deliveredAt,
    });
    await assertFails(batch.commit());
  });

  emulatorTest('a missing delivery timestamp is rejected', async () => {
    const batch = requestBatch(customerDb(), {
      orderId: 'order-4', orderItem: ITEM_A, deliveredAt,
    });
    await assertFails(batch.commit());
  });

  emulatorTest('an expired window is rejected', async () => {
    const oldDelivered = Timestamp.fromDate(new Date(Date.now() - 10 * DAY_MS));
    const batch = requestBatch(customerDb(), {
      orderId: 'order-5', orderItem: ITEM_A, deliveredAt: oldDelivered,
    });
    await assertFails(batch.commit());
  });

  emulatorTest('a request inside the window is accepted (6 days after delivery)', async () => {
    const recent = Timestamp.fromMillis(Date.now() - 6 * DAY_MS);
    await seedOrder('order-recent', { deliveredAt: recent });
    const batch = requestBatch(customerDb(), {
      orderId: 'order-recent', orderItem: ITEM_A, deliveredAt: recent,
    });
    await assertSucceeds(batch.commit());
  });

  emulatorTest('a forged deliveredAt is rejected', async () => {
    const batch = requestBatch(customerDb(), {
      orderId: 'order-1',
      orderItem: ITEM_A,
      deliveredAt: Timestamp.fromDate(new Date(Date.now() + DAY_MS)),
    });
    await assertFails(batch.commit());
  });

  emulatorTest('quantity above remaining quantity is rejected', async () => {
    const lockId = 'order-1_prod-a';
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('returnItemLocks').doc(lockId).set({
        schema: 'dealsonwheels.return-item-lock', version: 1,
        orderId: 'order-1', productId: 'prod-a', customerUid: 'cust-1',
        orderedQuantity: 3, remainingQuantity: 1, activeCaseId: null,
        updatedAt: Timestamp.fromDate(new Date(0)),
      });
    });
    const batch = requestBatch(customerDb(), {
      orderId: 'order-1', orderItem: ITEM_A, quantity: 2, deliveredAt,
      lockActiveCaseId: null,
    });
    await assertFails(batch.commit());

    const okBatch = requestBatch(customerDb(), {
      orderId: 'order-1', orderItem: ITEM_A, quantity: 1, deliveredAt,
      lockActiveCaseId: null,
    });
    await assertSucceeds(okBatch.commit());
  });

  emulatorTest('an active request blocks another request for the same item', async () => {
    const first = requestBatch(customerDb(), {
      orderId: 'order-1', orderItem: ITEM_A, deliveredAt, caseId: 'case-1',
    });
    await assertSucceeds(first.commit());

    // A different case tries to take over the already-active lock.
    const second = requestBatch(customerDb(), {
      orderId: 'order-1', orderItem: ITEM_A, deliveredAt, caseId: 'case-2', lockActiveCaseId: null,
    });
    await assertFails(second.commit());
  });

  emulatorTest('concurrent duplicate requests: exactly one becomes active', async () => {
    const [a, b] = await Promise.allSettled([
      requestBatch(customerDb(), { orderId: 'order-1', orderItem: ITEM_A, deliveredAt, caseId: 'case-a' }).commit(),
      requestBatch(customerDb(), { orderId: 'order-1', orderItem: ITEM_A, deliveredAt, caseId: 'case-b' }).commit(),
    ]);
    const fulfilled = [a, b].filter((r) => r.status === 'fulfilled');
    expect(fulfilled).toHaveLength(1);
  });

  emulatorTest('different order items have independent locks', async () => {
    await assertSucceeds(
      requestBatch(customerDb(), { orderId: 'order-6', orderItem: ITEM_A, deliveredAt, caseId: 'case-a' }).commit()
    );
    await assertSucceeds(
      requestBatch(customerDb(), { orderId: 'order-6', orderItem: ITEM_B, deliveredAt, caseId: 'case-b' }).commit()
    );
  });

  emulatorTest('a rejected case clears the lock and allows a later request', async () => {
    await assertSucceeds(
      requestBatch(customerDb(), { orderId: 'order-1', orderItem: ITEM_A, deliveredAt, caseId: 'case-1' }).commit()
    );

    // Admin rejects: case update + history + lock clear in the same batch.
    await assertSucceeds(
      adminTransitionBatch(adminDb(), {
        fromStatus: 'requested',
        toStatus: 'rejected',
        reason: 'Outside policy',
        lockUpdate: { activeCaseId: null },
      }).commit()
    );

    // Later eligible request reuses the cleared lock.
    await assertSucceeds(
      requestBatch(customerDb(), {
        orderId: 'order-1', orderItem: ITEM_A, deliveredAt, caseId: 'case-2', lockActiveCaseId: null,
      }).commit()
    );
  });

  emulatorTest('admin rejection without clearing the lock is denied', async () => {
    await assertSucceeds(
      requestBatch(customerDb(), { orderId: 'order-1', orderItem: ITEM_A, deliveredAt, caseId: 'case-1' }).commit()
    );
    await assertFails(
      adminTransitionBatch(adminDb(), {
        fromStatus: 'requested', toStatus: 'rejected', reason: 'No lock clear',
      }).commit()
    );
  });

  emulatorTest('admin transition without an audit event is denied', async () => {
    await seedCase({ status: 'requested' });
    await assertFails(
      adminDb().collection('returnRequests').doc('case-1').update({
        status: 'approved', adminUid: 'admin-1', adminReason: '', updatedAt: serverTimestamp(),
      })
    );
  });

  emulatorTest('admin approval is allowed and keeps the lock', async () => {
    await assertSucceeds(
      requestBatch(customerDb(), { orderId: 'order-1', orderItem: ITEM_A, deliveredAt, caseId: 'case-1' }).commit()
    );
    await assertSucceeds(
      adminTransitionBatch(adminDb(), {
        fromStatus: 'requested', toStatus: 'approved',
      }).commit()
    );
  });

  emulatorTest('approved -> received is allowed; requested -> received is not', async () => {
    await seedCase({ status: 'approved' });
    await assertSucceeds(
      adminTransitionBatch(adminDb(), {
        fromStatus: 'approved',
        toStatus: 'received',
        extraCaseFields: {
          receivedAt: serverTimestamp(),
          receivedBy: 'admin-1',
        },
      }).commit()
    );

    await testEnv.clearFirestore();
    await seedOrder('order-1', { deliveredAt });
    await seedCase({ caseId: 'case-2', status: 'requested' });
    await assertFails(
      adminTransitionBatch(adminDb(), {
        caseId: 'case-2',
        fromStatus: 'requested',
        toStatus: 'received',
        extraCaseFields: {
          receivedAt: serverTimestamp(),
          receivedBy: 'admin-1',
        },
      }).commit()
    );
  });

  emulatorTest('received -> inspected validates the inspection record', async () => {
    await seedCase({ status: 'received' });
    const validInspection = {
      quantityReceived: 2,
      condition: 'Scratched but functional',
      notes: 'Packaging damaged',
      resellable: false,
      inspectedBy: 'admin-1',
      inspectedAt: serverTimestamp(),
    };
    await assertSucceeds(
      adminTransitionBatch(adminDb(), {
        fromStatus: 'received',
        toStatus: 'inspected',
        extraCaseFields: { inspection: validInspection },
      }).commit()
    );
  });

  emulatorTest('inspection quantity boundaries are enforced', async () => {
    const baseInspection = {
      condition: 'ok', notes: '', resellable: true,
      inspectedBy: 'admin-1', inspectedAt: serverTimestamp(),
    };
    for (const quantityReceived of [0, 4]) {
      await testEnv.clearFirestore();
      await seedOrder('order-1', { deliveredAt });
      await seedCase({ status: 'received' });
      await assertFails(
        adminTransitionBatch(adminDb(), {
          fromStatus: 'received',
          toStatus: 'inspected',
          extraCaseFields: { inspection: { ...baseInspection, quantityReceived } },
        }).commit()
      );
    }
  });

  emulatorTest('inspection requires a condition', async () => {
    await seedCase({ status: 'received' });
    await assertFails(
      adminTransitionBatch(adminDb(), {
        fromStatus: 'received',
        toStatus: 'inspected',
        extraCaseFields: {
          inspection: {
            quantityReceived: 1, condition: '', notes: '', resellable: true,
            inspectedBy: 'admin-1', inspectedAt: serverTimestamp(),
          },
        },
      }).commit()
    );
  });

  emulatorTest('resolution clears the lock and reduces remaining quantity', async () => {
    await seedCase({
      status: 'inspected',
      lockRemaining: 3,
      inspection: {
        quantityReceived: 2, condition: 'ok', notes: '', resellable: false,
        inspectedBy: 'admin-1', inspectedAt: Timestamp.fromDate(new Date(0)),
      },
    });
    await assertSucceeds(
      adminTransitionBatch(adminDb(), {
        fromStatus: 'inspected',
        toStatus: 'resolved',
        reason: 'Refund approved',
        extraCaseFields: {
          resolution: {
            type: 'refund_due', notes: 'Bank transfer', resolvedBy: 'admin-1',
            resolvedAt: serverTimestamp(),
          },
        },
        lockUpdate: { activeCaseId: null, remainingQuantity: 1 },
      }).commit()
    );
  });

  emulatorTest('resolution with a wrong remaining quantity is denied', async () => {
    await seedCase({
      status: 'inspected',
      lockRemaining: 3,
      inspection: {
        quantityReceived: 2, condition: 'ok', notes: '', resellable: false,
        inspectedBy: 'admin-1', inspectedAt: Timestamp.fromDate(new Date(0)),
      },
    });
    await assertFails(
      adminTransitionBatch(adminDb(), {
        fromStatus: 'inspected',
        toStatus: 'resolved',
        reason: 'Refund approved',
        extraCaseFields: {
          resolution: {
            type: 'refund_due', notes: '', resolvedBy: 'admin-1',
            resolvedAt: serverTimestamp(),
          },
        },
        lockUpdate: { activeCaseId: null, remainingQuantity: 2 }, // should be 1
      }).commit()
    );
  });

  emulatorTest('no_action resolution keeps the remaining quantity', async () => {
    await seedCase({
      status: 'inspected',
      lockRemaining: 3,
      inspection: {
        quantityReceived: 2, condition: 'ok', notes: '', resellable: false,
        inspectedBy: 'admin-1', inspectedAt: Timestamp.fromDate(new Date(0)),
      },
    });
    await assertSucceeds(
      adminTransitionBatch(adminDb(), {
        fromStatus: 'inspected',
        toStatus: 'resolved',
        reason: 'Not eligible',
        extraCaseFields: {
          resolution: {
            type: 'no_action', notes: '', resolvedBy: 'admin-1',
            resolvedAt: serverTimestamp(),
          },
        },
        lockUpdate: { activeCaseId: null, remainingQuantity: 3 },
      }).commit()
    );
  });

  emulatorTest('an invalid transition is rejected', async () => {
    await seedCase({ status: 'approved' });
    // approved -> resolved is not in the matrix.
    await assertFails(
      adminTransitionBatch(adminDb(), {
        fromStatus: 'approved',
        toStatus: 'resolved',
        reason: 'skip',
        extraCaseFields: {
          resolution: {
            type: 'refund_due', notes: '', resolvedBy: 'admin-1',
            resolvedAt: serverTimestamp(),
          },
        },
        lockUpdate: { activeCaseId: null, remainingQuantity: 3 },
      }).commit()
    );
  });

  emulatorTest('audit history is append-only', async () => {
    await seedCase({ status: 'requested' });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore()
        .collection('returnRequests').doc('case-1')
        .collection('history').doc('event-1')
        .set({
          fromStatus: 'requested', toStatus: 'approved', by: 'admin-1',
          at: Timestamp.fromDate(new Date(0)), reason: '', action: 'approved',
        });
    });
    const admin = adminDb();
    const eventRef = admin.collection('returnRequests').doc('case-1').collection('history').doc('event-1');
    await assertFails(eventRef.update({ reason: 'tampered' }));
    await assertFails(eventRef.delete());
    await assertFails(customerDb().collection('returnRequests').doc('case-1').collection('history').doc('event-1').update({ reason: 'tampered' }));
  });

  emulatorTest('a standalone no-op history event is denied', async () => {
    await seedCase({ status: 'requested' });
    const db = adminDb();
    await assertFails(
      db.collection('returnRequests').doc('case-1').collection('history').doc('ev-standalone').set({
        fromStatus: 'requested',
        toStatus: 'requested',
        by: 'admin-1',
        at: serverTimestamp(),
        reason: '',
        action: 'approved',
      })
    );
  });

  emulatorTest('a history event whose action does not match the transition is denied', async () => {
    await seedCase({ status: 'requested' });
    await assertFails(
      adminTransitionBatch(adminDb(), {
        fromStatus: 'requested',
        toStatus: 'approved',
        action: 'received',
      }).commit()
    );
  });

  emulatorTest('two history events for one transition are denied', async () => {
    await seedCase({ status: 'requested' });
    const db = adminDb();
    const caseRef = db.collection('returnRequests').doc('case-1');
    const refA = caseRef.collection('history').doc('ev-a');
    const refB = caseRef.collection('history').doc('ev-b');
    const batch = db.batch();
    batch.update(caseRef, {
      status: 'approved', adminUid: 'admin-1', adminReason: '', lastEventId: 'ev-a',
      updatedAt: serverTimestamp(),
    });
    for (const ref of [refA, refB]) {
      batch.set(ref, {
        fromStatus: 'requested', toStatus: 'approved', by: 'admin-1',
        at: serverTimestamp(), reason: '', action: 'approved',
      });
    }
    await assertFails(batch.commit());
  });

  emulatorTest('history visibility follows case ownership', async () => {
    await seedCase({ status: 'requested' });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore()
        .collection('returnRequests').doc('case-1')
        .collection('history').doc('event-1')
        .set({ fromStatus: 'requested', toStatus: 'approved', by: 'admin-1', at: Timestamp.fromDate(new Date(0)), reason: '', action: 'approved' });
    });
    await assertSucceeds(customerDb('cust-1').collection('returnRequests').doc('case-1').collection('history').doc('event-1').get());
    await assertFails(customerDb('cust-2').collection('returnRequests').doc('case-1').collection('history').doc('event-1').get());
    await assertSucceeds(adminDb().collection('returnRequests').doc('case-1').collection('history').doc('event-1').get());
  });

  emulatorTest('concurrent admin resolutions: exactly one succeeds', async () => {
    await seedCase({
      status: 'inspected',
      lockRemaining: 3,
      inspection: {
        quantityReceived: 1, condition: 'ok', notes: '', resellable: false,
        inspectedBy: 'admin-1', inspectedAt: Timestamp.fromDate(new Date(0)),
      },
    });
    const make = () =>
      adminTransitionBatch(adminDb(), {
        fromStatus: 'inspected',
        toStatus: 'resolved',
        reason: 'Refund approved',
        extraCaseFields: {
          resolution: {
            type: 'refund_due', notes: '', resolvedBy: 'admin-1',
            resolvedAt: serverTimestamp(),
          },
        },
        lockUpdate: { activeCaseId: null, remainingQuantity: 2 },
      }).commit();

    const results = await Promise.allSettled([make(), make()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  emulatorTest('the original order and COD records are not modified', async () => {
    await seedOrder('order-1', {
      deliveredAt,
      paymentStatus: 'collected',
      paymentCollectedAmountMinor: 89997,
    });
    await seedCase({ status: 'received' });
    const before = await (async () => {
      let snap;
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        snap = await ctx.firestore().collection('orders').doc('order-1').get();
      });
      return snap.data();
    })();

    await assertSucceeds(
      adminTransitionBatch(adminDb(), {
        fromStatus: 'received',
        toStatus: 'inspected',
        extraCaseFields: {
          inspection: {
            quantityReceived: 1, condition: 'ok', notes: '', resellable: true,
            inspectedBy: 'admin-1', inspectedAt: serverTimestamp(),
          },
        },
      }).commit()
    );

    let after;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      after = (await ctx.firestore().collection('orders').doc('order-1').get()).data();
    });
    expect(after.status).toBe(before.status);
    expect(after.paymentStatus).toBe(before.paymentStatus);
    expect(after.paymentCollectedAmountMinor).toBe(before.paymentCollectedAmountMinor);
    expect(after.totalMinor).toBe(before.totalMinor);
  });

  emulatorTest('a customer cannot change admin-controlled fields', async () => {
    await assertSucceeds(
      requestBatch(customerDb(), { orderId: 'order-1', orderItem: ITEM_A, deliveredAt, caseId: 'case-1' }).commit()
    );
    const db = customerDb();
    await assertFails(
      db.collection('returnRequests').doc('case-1').update({ status: 'approved' })
    );
    await assertFails(
      db.collection('returnRequests').doc('case-1').update({ refundAmountMinor: 1000 })
    );
    await assertFails(
      db.collection('returnRequests').doc('case-1').update({ inspection: { notes: 'x' } })
    );
    await assertFails(db.collection('returnRequests').doc('case-1').delete());
  });

  emulatorTest('forged item name or price is rejected', async () => {
    const forgedName = requestBatch(customerDb(), {
      orderId: 'order-1',
      orderItem: { ...ITEM_A, productName: 'Cheap Knockoff' },
      deliveredAt,
    });
    await assertFails(forgedName.commit());

    const forgedPrice = requestBatch(customerDb(), {
      orderId: 'order-1',
      orderItem: { ...ITEM_A, unitPriceMinor: 1 },
      deliveredAt,
    });
    await assertFails(forgedPrice.commit());
  });

  emulatorTest('item not belonging to the order is rejected', async () => {
    const batch = requestBatch(customerDb(), {
      orderId: 'order-1', orderItem: ITEM_B, deliveredAt,
    });
    await assertFails(batch.commit());
  });
});
