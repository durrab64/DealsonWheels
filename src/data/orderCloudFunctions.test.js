// @vitest-environment node
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signOut } from 'firebase/auth';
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

beforeAll(async () => {
  const probe = async (url) => {
    try { await fetch(url, { signal: AbortSignal.timeout(2000) }); return true; } catch { return false; }
  };
  const [f, a, fn] = await Promise.all([probe(FIRESTORE_URL), probe(AUTH_URL), probe('http://127.0.0.1:5001')]);
  if (!f || !a || !fn) return;

  const { app } = await import('../firebase/config.js');
  appRef = app;
  connectAuthEmulator(getAuth(appRef), AUTH_URL, { disableWarnings: true });
  connectFunctionsEmulator(getFunctions(appRef, 'asia-south1'), '127.0.0.1', 5001);
  connectFirestoreEmulator(getFirestore(appRef), '127.0.0.1', 8080);

  const fs = await import('fs');
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-test',
    firestore: { host: '127.0.0.1', port: 8080, rules: fs.readFileSync('firestore.rules', 'utf8') },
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
  // A positive fee is required (zero-fee active configs are invalid); more
  // delivery-fee behavior is covered by orderDelivery.functions.test.js.
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().collection('settings').doc('delivery').set({
      schema: 'dealsonwheels.delivery-config',
      version: 1,
      active: true,
      currency: 'PKR',
      feeMinor: 15000,
      coverage: {
        mode: 'allowlist',
        cities: [{ city: 'Lahore', areas: [] }],
      },
      updatedAt: new Date(),
      updatedBy: 'test-admin',
    });
  });
});

const emulatorTest = (name, fn, timeout = 30000) =>
  it(name, async (ctx) => {
    if (!emulatorsReady) { ctx.skip(); return; }
    await fn();
  }, timeout);

const signInCustomer = async () => {
  const email = `cust-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
  const cred = await createUserWithEmailAndPassword(getAuth(appRef), email, 'Passw0rd!23');
  return cred.user;
};

const callFn = async (name, payload) => {
  const callable = httpsCallable(getFunctions(appRef, 'asia-south1'), name);
  return callable(payload);
};

// Helper to write a cart for a user via admin SDK
const writeCart = async (uid, items) => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const batch = db.batch();
    items.forEach((item) => {
      batch.set(db.collection('carts').doc(uid).collection('items').doc(item.id), item);
    });
    batch.set(db.collection('carts').doc(uid), {
      schema: 'dealsonwheels.cart',
      version: 2,
      currency: 'PKR',
      uid,
      itemCount: items.length,
      updatedAt: Date.now(),
      revision: 1,
    });
    await batch.commit();
  });
};

const readCart = async (uid) => {
  let result;
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const itemsSnap = await db.collection('carts').doc(uid).collection('items').get();
    const metaSnap = await db.collection('carts').doc(uid).get();
    result = {
      items: itemsSnap.docs.map((d) => d.data()),
      meta: metaSnap.exists ? metaSnap.data() : null,
    };
  });
  return result;
};

describe('CP6.3.1 Order Cloud Function tests', () => {
  // --- Rejection tests ---
  emulatorTest('createOrder: unauthenticated rejected', async () => {
    await signOut(getAuth(appRef)).catch(() => {});
    try {
      await callFn('createOrder', { delivery: { recipientName: 'Test', phone: '03001234567', city: 'Lahore', area: 'Gulberg', address: '123 Main St Long Enough' }, idempotencyKey: 'key-unauth-long' });
      expect(true).toBe(false);
    } catch (e) {
      expect(e.code).toBe('functions/unauthenticated');
    }
  });

  emulatorTest('createOrder: empty cart rejected', async () => {
    await signInCustomer();
    try {
      await callFn('createOrder', { delivery: { recipientName: 'Test', phone: '03001234567', city: 'Lahore', area: 'Gulberg', address: '123 Main St Long Enough' }, idempotencyKey: 'key-empty-long' });
      expect(true).toBe(false);
    } catch (e) {
      expect(e.code).toBe('functions/failed-precondition');
    }
  });

  // --- Success tests ---
  emulatorTest('createOrder: valid COD order creation', async () => {
    const user = await signInCustomer();
    const uid = user.uid;
    await writeCart(uid, [
      { id: 'parts-wheels-forged-alloy-wheels-18', productId: 'parts-wheels-forged-alloy-wheels-18', quantity: 2, name: 'Forged Alloy Wheels 18"', source: 'catalog', unitPrice: { currency: 'PKR', amountMinor: 29999 }, priceStatus: 'resolved', addedAt: Date.now(), updatedAt: Date.now() },
    ]);

    const result = await callFn('createOrder', {
      delivery: { recipientName: 'Test User', phone: '03001234567', city: 'Lahore', area: 'Gulberg', address: '123 Main St Long Enough' },
      idempotencyKey: 'key-valid-order-1',
    });
    const data = result.data;
    expect(data.ok).toBe(true);
    expect(data.orderId).toBeTruthy();
    expect(data.idempotent).toBe(false);

    // Verify order in Firestore
    let orderSnap;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      orderSnap = await ctx.firestore().collection('orders').doc(data.orderId).get();
    });
    const order = orderSnap.data();
    expect(order.customerUid).toBe(uid);
    expect(order.paymentMethod).toBe('cod');
    expect(order.paymentStatus).toBe('unpaid');
    expect(order.status).toBe('pending');
    expect(order.currency).toBe('PKR');
    expect(order.items).toHaveLength(1);
    expect(order.items[0].productId).toBe('parts-wheels-forged-alloy-wheels-18');
    expect(order.items[0].quantity).toBe(2);
    expect(order.items[0].unitPriceMinor).toBe(29999);
    expect(order.items[0].lineTotalMinor).toBe(59998);
    expect(order.subtotalMinor).toBe(59998);
    // 59998 subtotal + 15000 delivery fee from the seeded configuration.
    expect(order.deliveryFeeMinor).toBe(15000);
    expect(order.totalMinor).toBe(74998);
    expect(order.delivery.recipientName).toBe('Test User');

    // Cart should be cleared
    const cart = await readCart(uid);
    expect(cart.items).toHaveLength(0);
  });

  // --- Idempotency ---
  emulatorTest('createOrder: idempotent repeated request', async () => {
    const user = await signInCustomer();
    const uid = user.uid;
    await writeCart(uid, [
      { id: 'parts-wheels-forged-alloy-wheels-18', productId: 'parts-wheels-forged-alloy-wheels-18', quantity: 1, name: 'Forged Alloy Wheels 18"', source: 'catalog', unitPrice: { currency: 'PKR', amountMinor: 29999 }, priceStatus: 'resolved', addedAt: Date.now(), updatedAt: Date.now() },
    ]);

    const key = 'key-idempotent-test';
    const r1 = await callFn('createOrder', {
      delivery: { recipientName: 'Test', phone: '03001234567', city: 'Lahore', area: 'Gulberg', address: '123 Main St Long Enough' },
      idempotencyKey: key,
    });
    const r2 = await callFn('createOrder', {
      delivery: { recipientName: 'Test', phone: '03001234567', city: 'Lahore', area: 'Gulberg', address: '123 Main St Long Enough' },
      idempotencyKey: key,
    });

    expect(r1.data.orderId).toBe(r2.data.orderId);
    expect(r2.data.idempotent).toBe(true);
  });

  // --- Cross-customer idempotency ---
  emulatorTest('createOrder: cross-customer idempotency rejected', async () => {
    const user1 = await signInCustomer();
    const uid1 = user1.uid;
    await writeCart(uid1, [
      { id: 'parts-wheels-forged-alloy-wheels-18', productId: 'parts-wheels-forged-alloy-wheels-18', quantity: 1, name: 'Forged Alloy Wheels 18"', source: 'catalog', unitPrice: { currency: 'PKR', amountMinor: 29999 }, priceStatus: 'resolved', addedAt: Date.now(), updatedAt: Date.now() },
    ]);

    const key = 'key-cross-customer';
    await callFn('createOrder', {
      delivery: { recipientName: 'Test', phone: '03001234567', city: 'Lahore', area: 'Gulberg', address: '123 Main St Long Enough' },
      idempotencyKey: key,
    });

    // Sign in as different customer
    await signOut(getAuth(appRef));
    const user2 = await signInCustomer();
    await writeCart(user2.uid, [
      { id: 'parts-wheels-forged-alloy-wheels-18', productId: 'parts-wheels-forged-alloy-wheels-18', quantity: 1, name: 'Forged Alloy Wheels 18"', source: 'catalog', unitPrice: { currency: 'PKR', amountMinor: 29999 }, priceStatus: 'resolved', addedAt: Date.now(), updatedAt: Date.now() },
    ]);

    try {
      await callFn('createOrder', {
        delivery: { recipientName: 'Test2', phone: '03001234567', city: 'Lahore', area: 'Gulberg', address: '123 Main St Long Enough' },
        idempotencyKey: key,
      });
      expect(true).toBe(false);
    } catch (e) {
      expect(e.code).toBe('functions/permission-denied');
    }
  });

  // --- Failed creation preserves cart ---
  emulatorTest('createOrder: invalid product preserves cart', async () => {
    const user = await signInCustomer();
    const uid = user.uid;
    await writeCart(uid, [
      { id: 'unknown-product-xyz', productId: 'unknown-product-xyz', quantity: 1, name: 'Unknown', source: 'catalog', addedAt: Date.now(), updatedAt: Date.now() },
    ]);

    try {
      await callFn('createOrder', {
        delivery: { recipientName: 'Test', phone: '03001234567', city: 'Lahore', area: 'Gulberg', address: '123 Main St Long Enough' },
        idempotencyKey: 'key-invalid-product',
      });
      expect(true).toBe(false);
    } catch (e) {
      expect(e.code).toBe('functions/invalid-argument');
    }

    // Cart should still have the item
    const cart = await readCart(uid);
    expect(cart.items).toHaveLength(1);
  });

  // --- Concurrent idempotency ---
  emulatorTest('createOrder: concurrent duplicate submissions', async () => {
    const user = await signInCustomer();
    const uid = user.uid;
    await writeCart(uid, [
      { id: 'parts-wheels-forged-alloy-wheels-18', productId: 'parts-wheels-forged-alloy-wheels-18', quantity: 1, name: 'Forged Alloy Wheels 18"', source: 'catalog', unitPrice: { currency: 'PKR', amountMinor: 29999 }, priceStatus: 'resolved', addedAt: Date.now(), updatedAt: Date.now() },
    ]);

    const key = 'key-concurrent-idempotent';
    const delivery = { recipientName: 'Test', phone: '03001234567', city: 'Lahore', area: 'Gulberg', address: '123 Main St Long Enough' };

    const [r1, r2] = await Promise.allSettled([
      callFn('createOrder', { delivery, idempotencyKey: key }),
      callFn('createOrder', { delivery, idempotencyKey: key }),
    ]);

    // Both should succeed
    expect(r1.status).toBe('fulfilled');
    expect(r2.status).toBe('fulfilled');

    const id1 = r1.value.data.orderId;
    const id2 = r2.value.data.orderId;
    expect(id1).toBe(id2);

    // Only one order document
    let orders;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const snap = await ctx.firestore().collection('orders').get();
      orders = snap.docs;
    });
    expect(orders).toHaveLength(1);

    // Cart cleared
    const cart = await readCart(uid);
    expect(cart.items).toHaveLength(0);
  });

  // --- Quantity validation ---
  emulatorTest('createOrder: quantity above 99 rejected', async () => {
    const user = await signInCustomer();
    const uid = user.uid;
    await writeCart(uid, [
      { id: 'parts-wheels-forged-alloy-wheels-18', productId: 'parts-wheels-forged-alloy-wheels-18', quantity: 100, name: 'Forged Alloy Wheels 18"', source: 'catalog', unitPrice: { currency: 'PKR', amountMinor: 29999 }, priceStatus: 'resolved', addedAt: Date.now(), updatedAt: Date.now() },
    ]);

    try {
      await callFn('createOrder', {
        delivery: { recipientName: 'Test', phone: '03001234567', city: 'Lahore', area: 'Gulberg', address: '123 Main St Long Enough' },
        idempotencyKey: 'key-qty-100',
      });
      expect(true).toBe(false);
    } catch (e) {
      expect(e.code).toBe('functions/invalid-argument');
    }
  });

  // --- updateOrderStatus tests ---
  emulatorTest('updateOrderStatus: unauthenticated rejected', async () => {
    await signOut(getAuth(appRef)).catch(() => {});
    try {
      await callFn('updateOrderStatus', { orderId: 'fake', newStatus: 'confirmed' });
      expect(true).toBe(false);
    } catch (e) {
      expect(e.code).toBe('functions/unauthenticated');
    }
  });

  emulatorTest('updateOrderStatus: customer rejected', async () => {
    await signInCustomer();
    try {
      await callFn('updateOrderStatus', { orderId: 'fake', newStatus: 'confirmed' });
      expect(true).toBe(false);
    } catch (e) {
      expect(e.code).toBe('functions/permission-denied');
    }
  });

  // --- confirmPaymentCollection tests ---
  emulatorTest('confirmPaymentCollection: unauthenticated rejected', async () => {
    await signOut(getAuth(appRef)).catch(() => {});
    try {
      await callFn('confirmPaymentCollection', { orderId: 'fake' });
      expect(true).toBe(false);
    } catch (e) {
      expect(e.code).toBe('functions/unauthenticated');
    }
  });

  emulatorTest('confirmPaymentCollection: customer rejected', async () => {
    await signInCustomer();
    try {
      await callFn('confirmPaymentCollection', { orderId: 'fake' });
      expect(true).toBe(false);
    } catch (e) {
      expect(e.code).toBe('functions/permission-denied');
    }
  });
});
