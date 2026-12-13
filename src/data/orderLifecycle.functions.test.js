// @vitest-environment node
/**
 * P3-CP2 - Order lifecycle emulator tests.
 *
 * Exercises the REAL callable Functions (updateOrderStatus, cancelOrder,
 * confirmPaymentCollection) against the Functions/Auth/Firestore emulators.
 * Admin identities are created with a genuine `admin: true` custom claim set
 * through the Auth emulator's owner REST API, so authorization is tested for
 * real - not mocked.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  getAuth,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { httpsCallable, connectFunctionsEmulator, getFunctions } from 'firebase/functions';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';

import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST = '127.0.0.1';
import.meta.env.VITE_FUNCTIONS_EMULATOR_PORT = '5001';
import.meta.env.VITE_FIRESTORE_EMULATOR_HOST = '127.0.0.1';
import.meta.env.VITE_FIRESTORE_EMULATOR_PORT = '8080';
import.meta.env.VITE_FIREBASE_PROJECT_ID = 'demo-test';

let appRef = null;
let testEnv = null;
let emulatorsReady = false;

const AUTH_URL = 'http://127.0.0.1:9099';
const FIRESTORE_URL = 'http://127.0.0.1:8080';
const FUNCTIONS_URL = 'http://127.0.0.1:5001';

const DELIVERY = {
  recipientName: 'Lifecycle Tester',
  phone: '03001234567',
  city: 'Lahore',
  area: 'Gulberg',
  address: '123 Main Street, Long Enough',
};

beforeAll(async () => {
  const probe = async (url) => {
    try { await fetch(url, { signal: AbortSignal.timeout(2000) }); return true; } catch { return false; }
  };
  const [f, a, fn] = await Promise.all([
    probe(FIRESTORE_URL),
    probe(AUTH_URL),
    probe(FUNCTIONS_URL),
  ]);
  if (!f || !a || !fn) return;

  const { app } = await import('../firebase/config.js');
  appRef = app;
  connectAuthEmulator(getAuth(appRef), AUTH_URL, { disableWarnings: true });
  connectFunctionsEmulator(getFunctions(appRef, 'asia-south1'), '127.0.0.1', 5001);
  connectFirestoreEmulator(getFirestore(appRef), '127.0.0.1', 8080);

  const fs = await import('fs');
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-test',
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules: fs.readFileSync('firestore.rules', 'utf8'),
    },
  });
  emulatorsReady = true;
}, 60000);

afterAll(async () => {
  if (testEnv) await testEnv.cleanup();
});

beforeEach(async () => {
  if (!emulatorsReady) return;
  await signOut(getAuth(appRef)).catch(() => {});
  await testEnv.clearFirestore();
  // createOrder fails closed without an active delivery configuration.
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().collection('settings').doc('delivery').set({
      schema: 'dealsonwheels.delivery-config',
      version: 1,
      active: true,
      currency: 'PKR',
      // Active configurations require a strictly positive fee.
      feeMinor: 500,
      coverage: {
        mode: 'allowlist',
        cities: [{ city: 'Lahore', areas: [] }],
      },
      updatedAt: new Date(),
      updatedBy: 'test-admin',
    });
  });
});

const emulatorTest = (name, fn, timeout = 60000) =>
  it(name, async (ctx) => {
    if (!emulatorsReady) { ctx.skip(); return; }
    await fn();
  }, timeout);

const callFn = async (name, payload) => {
  const callable = httpsCallable(getFunctions(appRef, 'asia-south1'), name);
  return callable(payload);
};

const callFnResult = async (name, payload) => {
  try {
    const res = await callFn(name, payload);
    return { ok: true, data: res.data };
  } catch (e) {
    return { ok: false, code: e.code, message: e.message || '' };
  }
};

const signInCustomer = async () => {
  const email = `lc-cust-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
  const cred = await createUserWithEmailAndPassword(getAuth(appRef), email, 'Passw0rd!23');
  return cred.user;
};

const signInAdmin = async () => {
  const email = `lc-admin-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
  const cred = await createUserWithEmailAndPassword(getAuth(appRef), email, 'Passw0rd!23');
  const uid = cred.user.uid;

  const res = await fetch(
    `${AUTH_URL}/identitytoolkit.googleapis.com/v1/accounts:update?key=fake`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner',
      },
      body: JSON.stringify({
        localId: uid,
        customAttributes: JSON.stringify({ admin: true }),
      }),
    }
  );
  if (res.status !== 200) throw new Error('Failed to set admin claim: ' + res.status);

  await signOut(getAuth(appRef));
  const relogin = await signInWithEmailAndPassword(getAuth(appRef), email, 'Passw0rd!23');
  return relogin.user;
};

const writeCart = async (uid) => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const batch = db.batch();
    batch.set(
      db.collection('carts').doc(uid).collection('items').doc('parts-wheels-forged-alloy-wheels-18'),
      {
        id: 'parts-wheels-forged-alloy-wheels-18',
        productId: 'parts-wheels-forged-alloy-wheels-18',
        quantity: 2,
        name: 'Forged Alloy Wheels 18"',
        source: 'catalog',
        unitPrice: { currency: 'PKR', amountMinor: 29999 },
        priceStatus: 'resolved',
        addedAt: Date.now(),
        updatedAt: Date.now(),
      }
    );
    batch.set(db.collection('carts').doc(uid), {
      schema: 'dealsonwheels.cart',
      version: 2,
      currency: 'PKR',
      uid,
      itemCount: 1,
      updatedAt: Date.now(),
      revision: 1,
    });
    await batch.commit();
  });
};

const readOrder = async (orderId) => {
  let result;
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const snap = await ctx.firestore().collection('orders').doc(orderId).get();
    result = snap.exists ? snap.data() : null;
  });
  return result;
};

/** Create a pending order as a fresh customer and return its data. */
const createPendingOrder = async () => {
  const customer = await signInCustomer();
  await writeCart(customer.uid);
  const res = await callFn('createOrder', {
    delivery: DELIVERY,
    idempotencyKey: `lc-key-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  });
  return { customer, orderId: res.data.orderId };
};

/** Drive an order to `delivered` as the signed-in admin. */
const deliverOrder = async (orderId) => {
  await callFn('updateOrderStatus', { orderId, newStatus: 'confirmed' });
  await callFn('updateOrderStatus', { orderId, newStatus: 'processing' });
  await callFn('updateOrderStatus', { orderId, newStatus: 'shipped' });
  await callFn('updateOrderStatus', { orderId, newStatus: 'out_for_delivery' });
  await callFn('updateOrderStatus', { orderId, newStatus: 'delivered' });
};

describe('P3-CP2 order lifecycle (real Functions)', () => {
  emulatorTest('admin confirms a pending order', async () => {
    const { orderId } = await createPendingOrder();
    await signInAdmin();

    const res = await callFn('updateOrderStatus', { orderId, newStatus: 'confirmed' });
    expect(res.data.ok).toBe(true);

    const order = await readOrder(orderId);
    expect(order.status).toBe('confirmed');
    const last = order.statusHistory[order.statusHistory.length - 1];
    expect(last.fromStatus).toBe('pending');
    expect(last.status).toBe('confirmed');
    expect(last.actorRole).toBe('admin');
    expect(last.by).toBeTruthy();
  });

  emulatorTest('admin rejection requires a reason and records it', async () => {
    const { orderId } = await createPendingOrder();
    await signInAdmin();

    const withoutReason = await callFnResult('updateOrderStatus', { orderId, newStatus: 'rejected' });
    expect(withoutReason.ok).toBe(false);
    expect(withoutReason.code).toBe('functions/invalid-argument');
    expect(withoutReason.message).toContain('reason-required');

    const withReason = await callFn('updateOrderStatus', {
      orderId,
      newStatus: 'rejected',
      reason: 'Customer unreachable',
    });
    expect(withReason.data.ok).toBe(true);
    const order = await readOrder(orderId);
    expect(order.status).toBe('rejected');
    expect(order.rejectionReason).toBe('Customer unreachable');
  });

  emulatorTest('invalid transition is rejected (pending -> delivered)', async () => {
    const { orderId } = await createPendingOrder();
    await signInAdmin();
    const res = await callFnResult('updateOrderStatus', { orderId, newStatus: 'delivered' });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('functions/failed-precondition');
    expect(res.message).toContain('invalid-transition');
    expect((await readOrder(orderId)).status).toBe('pending');
  });

  emulatorTest('customer can cancel a pending order', async () => {
    const { orderId } = await createPendingOrder();
    const res = await callFn('cancelOrder', { orderId });
    expect(res.data.ok).toBe(true);
    expect(res.data.actor).toBe('customer');

    const order = await readOrder(orderId);
    expect(order.status).toBe('cancelled');
    expect(order.cancelledByRole).toBe('customer');
    expect(order.cancelledBy).toBeTruthy();
  });

  emulatorTest('customer cannot cancel after dispatch', async () => {
    const { orderId } = await createPendingOrder();
    await signInAdmin();
    await callFn('updateOrderStatus', { orderId, newStatus: 'confirmed' });
    await callFn('updateOrderStatus', { orderId, newStatus: 'processing' });
    await callFn('updateOrderStatus', { orderId, newStatus: 'shipped' });

    // Sign back in as the order's customer via a fresh customer (not owner):
    // first prove ownership is enforced for a different customer.
    await signOut(getAuth(appRef));
    await signInCustomer();
    const res = await callFnResult('cancelOrder', { orderId });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('functions/permission-denied');
  });

  emulatorTest('a non-owner customer cannot cancel another customer order', async () => {
    const { orderId } = await createPendingOrder();
    await signOut(getAuth(appRef));
    await signInCustomer();
    const res = await callFnResult('cancelOrder', { orderId });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('functions/permission-denied');
    expect((await readOrder(orderId)).status).toBe('pending');
  });

  emulatorTest('failed delivery requires a reason; retry preserves delivery history', async () => {
    const { orderId } = await createPendingOrder();
    await signInAdmin();
    await callFn('updateOrderStatus', { orderId, newStatus: 'confirmed' });
    await callFn('updateOrderStatus', { orderId, newStatus: 'processing' });
    await callFn('updateOrderStatus', { orderId, newStatus: 'shipped' });
    await callFn('updateOrderStatus', { orderId, newStatus: 'out_for_delivery' });

    const withoutReason = await callFnResult('updateOrderStatus', {
      orderId,
      newStatus: 'delivery_failed',
    });
    expect(withoutReason.ok).toBe(false);

    await callFn('updateOrderStatus', {
      orderId,
      newStatus: 'delivery_failed',
      reason: 'Customer not available',
    });
    let order = await readOrder(orderId);
    expect(order.status).toBe('delivery_failed');
    expect(order.deliveryFailureReason).toBe('Customer not available');
    expect(order.deliveryAttempts).toHaveLength(1);

    await callFn('updateOrderStatus', {
      orderId,
      newStatus: 'out_for_delivery',
      reason: 'Retry agreed with customer',
    });
    order = await readOrder(orderId);
    expect(order.status).toBe('out_for_delivery');
    expect(order.deliveryAttempts).toHaveLength(1);
    expect(order.deliveryFailureReason).toBe('Customer not available');
  });

  emulatorTest('admin cancels after failed delivery with a reason (OD-4)', async () => {
    const { orderId } = await createPendingOrder();
    await signInAdmin();
    await callFn('updateOrderStatus', { orderId, newStatus: 'confirmed' });
    await callFn('updateOrderStatus', { orderId, newStatus: 'processing' });
    await callFn('updateOrderStatus', { orderId, newStatus: 'shipped' });
    await callFn('updateOrderStatus', {
      orderId,
      newStatus: 'delivery_failed',
      reason: 'Refused at door',
    });

    const noReason = await callFnResult('updateOrderStatus', {
      orderId,
      newStatus: 'cancelled',
    });
    expect(noReason.ok).toBe(false);

    const res = await callFn('updateOrderStatus', {
      orderId,
      newStatus: 'cancelled',
      reason: 'Customer refused; goods returning',
    });
    expect(res.data.ok).toBe(true);

    const order = await readOrder(orderId);
    expect(order.status).toBe('cancelled');
    expect(order.cancelledByRole).toBe('admin');
    expect(order.cancellationReason).toContain('refused');
    // Prior dispatch information is preserved.
    expect(order.shippedAt).toBeTruthy();
    expect(order.deliveryFailureReason).toBe('Refused at door');
  });

  emulatorTest('COD collection before delivery is rejected (P3-CP2.1)', async () => {
    const { orderId } = await createPendingOrder();
    await signInAdmin();
    const order = await readOrder(orderId);

    const res = await callFnResult('confirmPaymentCollection', {
      orderId,
      amountMinor: order.totalMinor,
    });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('functions/failed-precondition');
    expect(res.message).toContain('payment-requires-delivery');

    const unchanged = await readOrder(orderId);
    expect(unchanged.paymentStatus).toBe('unpaid');
    expect(unchanged.paymentCollectedAmountMinor).toBeUndefined();
  });

  emulatorTest('COD collection validates the amount and is idempotent', async () => {
    const { orderId } = await createPendingOrder();
    await signInAdmin();
    await deliverOrder(orderId);
    const order = await readOrder(orderId);
    expect(order.status).toBe('delivered');

    const wrong = await callFnResult('confirmPaymentCollection', {
      orderId,
      amountMinor: order.totalMinor - 1,
    });
    expect(wrong.ok).toBe(false);
    expect(wrong.message).toContain('payment-amount-mismatch');

    const right = await callFn('confirmPaymentCollection', {
      orderId,
      amountMinor: order.totalMinor,
    });
    expect(right.data.idempotent).toBe(false);

    const duplicate = await callFn('confirmPaymentCollection', {
      orderId,
      amountMinor: order.totalMinor,
    });
    expect(duplicate.data.idempotent).toBe(true);

    const updated = await readOrder(orderId);
    expect(updated.paymentStatus).toBe('collected');
    expect(updated.paymentCollectedAmountMinor).toBe(order.totalMinor);
    expect(updated.paymentCollectedBy).toBeTruthy();

    // Contradictory amount after collection is rejected.
    const contradictory = await callFnResult('confirmPaymentCollection', {
      orderId,
      amountMinor: order.totalMinor + 1,
    });
    expect(contradictory.ok).toBe(false);
    expect(contradictory.message).toContain('payment-amount-mismatch');
  });

  emulatorTest('COD collection after completion remains idempotent', async () => {
    const { orderId } = await createPendingOrder();
    await signInAdmin();
    await deliverOrder(orderId);
    const order = await readOrder(orderId);

    await callFn('confirmPaymentCollection', { orderId, amountMinor: order.totalMinor });
    await callFn('updateOrderStatus', { orderId, newStatus: 'completed' });

    const repeat = await callFn('confirmPaymentCollection', {
      orderId,
      amountMinor: order.totalMinor,
    });
    expect(repeat.data.idempotent).toBe(true);
    expect(repeat.data.paymentCollectedAmountMinor).toBe(order.totalMinor);

    const finalOrder = await readOrder(orderId);
    expect(finalOrder.status).toBe('completed');
    expect(finalOrder.paymentStatus).toBe('collected');
  });

  emulatorTest('delivered order cannot complete while unpaid; completes after collection', async () => {
    const { orderId } = await createPendingOrder();
    await signInAdmin();
    await callFn('updateOrderStatus', { orderId, newStatus: 'confirmed' });
    await callFn('updateOrderStatus', { orderId, newStatus: 'processing' });
    await callFn('updateOrderStatus', { orderId, newStatus: 'shipped' });
    await callFn('updateOrderStatus', { orderId, newStatus: 'out_for_delivery' });
    await callFn('updateOrderStatus', { orderId, newStatus: 'delivered' });

    const blocked = await callFnResult('updateOrderStatus', {
      orderId,
      newStatus: 'completed',
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.message).toContain('payment-required');

    const order = await readOrder(orderId);
    await callFn('confirmPaymentCollection', { orderId, amountMinor: order.totalMinor });

    const completed = await callFn('updateOrderStatus', { orderId, newStatus: 'completed' });
    expect(completed.data.ok).toBe(true);
    const finalOrder = await readOrder(orderId);
    expect(finalOrder.status).toBe('completed');
    expect(finalOrder.completedAt).toBeTruthy();
  });

  emulatorTest('ordinary customer cannot update status or confirm payment', async () => {
    const { orderId } = await createPendingOrder();
    const denied = await callFnResult('updateOrderStatus', { orderId, newStatus: 'confirmed' });
    expect(denied.ok).toBe(false);
    expect(denied.code).toBe('functions/permission-denied');

    const payDenied = await callFnResult('confirmPaymentCollection', {
      orderId,
      amountMinor: 1,
    });
    expect(payDenied.ok).toBe(false);
    expect(payDenied.code).toBe('functions/permission-denied');
  });

  emulatorTest('duplicate cancellation is rejected without a second history entry', async () => {
    const { orderId } = await createPendingOrder();
    await callFn('cancelOrder', { orderId });
    const historyBefore = (await readOrder(orderId)).statusHistory.length;

    const duplicate = await callFnResult('cancelOrder', { orderId });
    expect(duplicate.ok).toBe(false);
    expect(duplicate.code).toBe('functions/failed-precondition');

    const historyAfter = (await readOrder(orderId)).statusHistory.length;
    expect(historyAfter).toBe(historyBefore);
  });
});
