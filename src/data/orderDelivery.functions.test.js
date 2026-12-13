// @vitest-environment node
/**
 * P3-CP4.2 - Delivery configuration, coverage and COD totals.
 *
 * Exercises the REAL createOrder / confirmPaymentCollection callables against
 * the Functions, Auth and Firestore emulators. Delivery configuration is
 * seeded through the Admin SDK test context (rules bypassed) - never through
 * client code.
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
const STATIC_PRODUCT_ID = 'parts-wheels-forged-alloy-wheels-18';
const UNIT_PRICE_MINOR = 29999;
const QUANTITY = 2;
const SUBTOTAL_MINOR = UNIT_PRICE_MINOR * QUANTITY;

const DELIVERY = {
  recipientName: 'Delivery Tester',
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
    probe('http://127.0.0.1:5001'),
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
  const email = `del-cust-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
  const cred = await createUserWithEmailAndPassword(getAuth(appRef), email, 'Passw0rd!23');
  return cred.user;
};

const signInAdmin = async () => {
  const email = `del-admin-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
  const cred = await createUserWithEmailAndPassword(getAuth(appRef), email, 'Passw0rd!23');
  const res = await fetch(
    `${AUTH_URL}/identitytoolkit.googleapis.com/v1/accounts:update?key=fake`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
      body: JSON.stringify({ localId: cred.user.uid, customAttributes: JSON.stringify({ admin: true }) }),
    }
  );
  if (res.status !== 200) throw new Error('claim setup failed: ' + res.status);
  await signOut(getAuth(appRef));
  const relogin = await signInWithEmailAndPassword(getAuth(appRef), email, 'Passw0rd!23');
  return relogin.user;
};

const writeCart = async (uid) => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const batch = db.batch();
    batch.set(db.collection('carts').doc(uid).collection('items').doc(STATIC_PRODUCT_ID), {
      id: STATIC_PRODUCT_ID,
      productId: STATIC_PRODUCT_ID,
      quantity: QUANTITY,
      name: 'Forged Alloy Wheels 18"',
      source: 'catalog',
      unitPrice: { currency: 'PKR', amountMinor: UNIT_PRICE_MINOR },
      priceStatus: 'resolved',
      addedAt: Date.now(),
      updatedAt: Date.now(),
    });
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

const baseConfig = () => ({
  schema: 'dealsonwheels.delivery-config',
  version: 1,
  active: true,
  currency: 'PKR',
  feeMinor: 15000,
  coverage: {
    mode: 'allowlist',
    cities: [
      { city: 'Lahore', areas: ['Gulberg'] },
      { city: 'Karachi', areas: [] },
    ],
  },
  updatedAt: new Date(),
  updatedBy: 'admin-1',
});

const setConfig = async (data) => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const ref = ctx.firestore().collection('settings').doc('delivery');
    if (data === null) await ref.delete();
    else await ref.set(data);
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

const readCart = async (uid) => {
  let result;
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const items = await db.collection('carts').doc(uid).collection('items').get();
    const meta = await db.collection('carts').doc(uid).get();
    result = { items: items.docs.length, metaExists: meta.exists };
  });
  return result;
};

const nextKey = () => `del-key-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const createOrder = async (overrides = {}) => {
  const user = await signInCustomer();
  await writeCart(user.uid);
  const res = await callFn('createOrder', {
    delivery: DELIVERY,
    idempotencyKey: nextKey(),
    ...overrides,
  });
  return { user, data: res.data };
};

describe('P3-CP4.2 delivery configuration (real Functions)', () => {
  emulatorTest('missing configuration rejects checkout and preserves the cart', async () => {
    await setConfig(null);
    const user = await signInCustomer();
    await writeCart(user.uid);
    const res = await callFnResult('createOrder', { delivery: DELIVERY, idempotencyKey: nextKey() });
    expect(res.ok).toBe(false);
    expect(res.message).toContain('delivery-not-configured');
    expect((await readCart(user.uid)).metaExists).toBe(true);
  });

  emulatorTest('inactive configuration rejects checkout', async () => {
    await setConfig({ ...baseConfig(), active: false });
    const user = await signInCustomer();
    await writeCart(user.uid);
    const res = await callFnResult('createOrder', { delivery: DELIVERY, idempotencyKey: nextKey() });
    expect(res.ok).toBe(false);
    expect(res.message).toContain('delivery-not-configured');
  });

  emulatorTest('an active zero fee is rejected by trusted validation', async () => {
    await setConfig({ ...baseConfig(), feeMinor: 0 });
    const user = await signInCustomer();
    await writeCart(user.uid);
    const res = await callFnResult('createOrder', { delivery: DELIVERY, idempotencyKey: nextKey() });
    expect(res.ok).toBe(false);
    expect(res.message).toContain('delivery-config-invalid');
    // Fail closed: the cart is untouched and no order exists.
    expect((await readCart(user.uid)).metaExists).toBe(true);
  });

  emulatorTest('invalid fee values reject checkout', async () => {
    for (const feeMinor of [-1, 10.5, '15000']) {
      await setConfig({ ...baseConfig(), feeMinor });
      const user = await signInCustomer();
      await writeCart(user.uid);
      const res = await callFnResult('createOrder', { delivery: DELIVERY, idempotencyKey: nextKey() });
      expect(res.ok, `fee ${feeMinor}`).toBe(false);
      expect(res.message).toContain('delivery-config-invalid');
    }
  });

  emulatorTest('wrong currency rejects checkout', async () => {
    await setConfig({ ...baseConfig(), currency: 'USD' });
    const user = await signInCustomer();
    await writeCart(user.uid);
    const res = await callFnResult('createOrder', { delivery: DELIVERY, idempotencyKey: nextKey() });
    expect(res.ok).toBe(false);
    expect(res.message).toContain('delivery-config-invalid');
  });

  emulatorTest('empty active coverage rejects checkout', async () => {
    await setConfig({ ...baseConfig(), coverage: { mode: 'allowlist', cities: [] } });
    const user = await signInCustomer();
    await writeCart(user.uid);
    const res = await callFnResult('createOrder', { delivery: DELIVERY, idempotencyKey: nextKey() });
    expect(res.ok).toBe(false);
    expect(res.message).toContain('delivery-config-invalid');
  });

  emulatorTest('unsupported city and area are rejected', async () => {
    await setConfig(baseConfig());
    const user = await signInCustomer();
    await writeCart(user.uid);

    const badCity = await callFnResult('createOrder', {
      delivery: { ...DELIVERY, city: 'Multan' },
      idempotencyKey: nextKey(),
    });
    expect(badCity.ok).toBe(false);
    expect(badCity.message).toContain('delivery-area-unsupported');

    const badArea = await callFnResult('createOrder', {
      delivery: { ...DELIVERY, area: 'Clifton' },
      idempotencyKey: nextKey(),
    });
    expect(badArea.ok).toBe(false);
    expect(badArea.message).toContain('delivery-area-unsupported');

    expect((await readCart(user.uid)).metaExists).toBe(true);
  });

  emulatorTest('supported city/area match is case- and whitespace-insensitive', async () => {
    await setConfig(baseConfig());
    const { data } = await createOrder({
      delivery: { ...DELIVERY, city: '  lahore ', area: 'GULBERG  ' },
    });
    expect(data.ok).toBe(true);
    expect(data.order.delivery.city).toBe('lahore');
  });

  emulatorTest('whole-city coverage works with an empty area list', async () => {
    await setConfig(baseConfig());
    const { data } = await createOrder({
      delivery: { ...DELIVERY, city: 'Karachi', area: 'Anywhere' },
    });
    expect(data.ok).toBe(true);
  });

  emulatorTest('configured fee is added and snapshotted with the config version', async () => {
    await setConfig(baseConfig());
    const { data } = await createOrder();
    expect(data.order.subtotalMinor).toBe(SUBTOTAL_MINOR);
    expect(data.order.deliveryFeeMinor).toBe(15000);
    expect(data.order.totalMinor).toBe(SUBTOTAL_MINOR + 15000);
    expect(data.order.deliveryConfigVersion).toBe(1);

    const stored = await readOrder(data.orderId);
    expect(stored.totalMinor).toBe(SUBTOTAL_MINOR + 15000);
  });

  emulatorTest('two configuration revisions produce distinguishable order snapshots', async () => {
    const revA = new Date('2026-03-01T10:00:00Z');
    const revB = new Date('2026-03-02T10:00:00Z');

    await setConfig({ ...baseConfig(), feeMinor: 15000, updatedAt: revA });
    const first = await createOrder();

    await setConfig({ ...baseConfig(), feeMinor: 16000, updatedAt: revB });
    const second = await createOrder();

    // The schema version stays 1; the revision identifies the actual config.
    expect(first.data.order.deliveryConfigVersion).toBe(1);
    expect(second.data.order.deliveryConfigVersion).toBe(1);
    expect(first.data.order.deliveryConfigRevision).toBe(String(revA.getTime()));
    expect(second.data.order.deliveryConfigRevision).toBe(String(revB.getTime()));
    expect(first.data.order.deliveryConfigRevision).not.toBe(
      second.data.order.deliveryConfigRevision
    );
    expect(first.data.order.deliveryFeeMinor).toBe(15000);
    expect(second.data.order.deliveryFeeMinor).toBe(16000);
  });

  emulatorTest('forged client fee and total cannot influence the server calculation', async () => {
    await setConfig(baseConfig());
    const { data } = await createOrder({
      deliveryFeeMinor: 0,
      totalMinor: 1,
      currency: 'USD',
      deliveryConfigVersion: 99,
    });
    expect(data.order.deliveryFeeMinor).toBe(15000);
    expect(data.order.totalMinor).toBe(SUBTOTAL_MINOR + 15000);
    expect(data.order.currency).toBe('PKR');
    expect(data.order.deliveryConfigVersion).toBe(1);
  });

  emulatorTest('idempotent repeats return the original order and fee', async () => {
    await setConfig(baseConfig());
    const user = await signInCustomer();
    await writeCart(user.uid);
    const key = nextKey();
    const first = await callFn('createOrder', { delivery: DELIVERY, idempotencyKey: key });
    const second = await callFn('createOrder', { delivery: DELIVERY, idempotencyKey: key });
    expect(second.data.orderId).toBe(first.data.orderId);
    expect(second.data.idempotent).toBe(true);
    expect(second.data.order.totalMinor).toBe(first.data.order.totalMinor);
  });

  emulatorTest('historical order without fee snapshot keeps its stored total for COD', async () => {
    const admin = await signInAdmin();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('orders').doc('legacy-1').set({
        orderId: 'legacy-1',
        customerUid: 'someone',
        status: 'delivered',
        paymentStatus: 'unpaid',
        paymentMethod: 'cod',
        currency: 'PKR',
        subtotalMinor: 5000,
        totalMinor: 5000,
        createdAt: new Date(),
        items: [],
        delivery: { city: 'Lahore', area: 'Gulberg', address: 'x', phone: '03001234567', recipientName: 'x' },
      });
    });

    const wrong = await callFnResult('confirmPaymentCollection', { orderId: 'legacy-1', amountMinor: 4999 });
    expect(wrong.ok).toBe(false);
    expect(wrong.message).toContain('payment-amount-mismatch');

    const exact = await callFn('confirmPaymentCollection', { orderId: 'legacy-1', amountMinor: 5000 });
    expect(exact.data.ok).toBe(true);
    void admin;
  });

  emulatorTest('a concurrent configuration change yields a consistent snapshot', async () => {
    const configA = baseConfig();
    await setConfig(configA);

    const user = await signInCustomer();
    await writeCart(user.uid);

    const update = testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('settings').doc('delivery').set({
        ...baseConfig(),
        feeMinor: 25000,
      });
    });

    const [orderOutcome] = await Promise.allSettled([
      callFn('createOrder', { delivery: DELIVERY, idempotencyKey: nextKey() }),
      update,
    ]);

    expect(orderOutcome.status).toBe('fulfilled');
    const order = orderOutcome.value.data.order;
    // Either the old or the new fee, but never a mixed/invalid total.
    expect([15000, 25000]).toContain(order.deliveryFeeMinor);
    expect(order.totalMinor).toBe(order.subtotalMinor + order.deliveryFeeMinor);
  });
});
