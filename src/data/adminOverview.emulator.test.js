// @vitest-environment node
/**
 * P3-CP8.2 - Read-time aggregation against the Firestore Emulator with the
 * REAL Security Rules.
 *
 * Pre-implementation gate: proves that the installed Firebase SDK supports
 * getCountFromServer and that rules govern the result (admin may count all
 * orders; customers and unauthenticated callers may not).
 *
 * P3-CP8.2.2: the seed uses explicit payment methods so COD metrics can be
 * proven to exclude non-COD and unattributed records, and the three-equality
 * aggregations are exercised before they are relied on.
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
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';

import.meta.env.VITE_FIRESTORE_EMULATOR_HOST = '127.0.0.1';
import.meta.env.VITE_FIRESTORE_EMULATOR_PORT = '8080';
// The environment guard requires both hosts when either is set. No callable
// is used in this suite; the Functions emulator is simply not started.
import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST = '127.0.0.1';
import.meta.env.VITE_FUNCTIONS_EMULATOR_PORT = '5001';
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
  const [f, a] = await Promise.all([probe(FIRESTORE_URL), probe(AUTH_URL)]);
  if (!f || !a) return;

  const { app } = await import('../firebase/config.js');
  appRef = app;
  connectAuthEmulator(getAuth(appRef), AUTH_URL, { disableWarnings: true });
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

const seed = {
  // Delivered, explicitly COD.
  'd-cod-collected': { status: 'delivered', paymentMethod: 'cod', paymentStatus: 'collected' },
  'd-cod-unpaid': { status: 'delivered', paymentMethod: 'cod', paymentStatus: 'unpaid' },
  'd-cod-missing-status': { status: 'delivered', paymentMethod: 'cod', paymentStatus: undefined },
  'd-cod-weird-status': { status: 'delivered', paymentMethod: 'cod', paymentStatus: 'refunded' },
  // Delivered, explicit non-COD.
  'd-other-collected': { status: 'delivered', paymentMethod: 'card', paymentStatus: 'collected' },
  'd-other-unpaid': { status: 'delivered', paymentMethod: 'card', paymentStatus: 'unpaid' },
  // Delivered, missing/unrecognized payment method.
  'd-missing-method': { status: 'delivered', paymentMethod: undefined, paymentStatus: 'collected' },
  'd-weird-method': { status: 'delivered', paymentMethod: 'crypto', paymentStatus: 'unpaid' },
  // Not delivered.
  'nd-cod-unpaid': { status: 'pending', paymentMethod: 'cod', paymentStatus: 'unpaid' },
  'done-cod-collected': { status: 'completed', paymentMethod: 'cod', paymentStatus: 'collected' },
};

beforeEach(async () => {
  if (!emulatorsReady) return;
  await signOut(getAuth(appRef)).catch(() => {});
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const batch = db.batch();
    for (const [id, fields] of Object.entries(seed)) {
      const record = {
        orderId: id,
        customerUid: 'cust-1',
        totalMinor: 1000,
        createdAt: new Date(),
        ...fields,
      };
      // Omit fields explicitly set to undefined.
      for (const key of Object.keys(record)) {
        if (record[key] === undefined) delete record[key];
      }
      batch.set(db.collection('orders').doc(id), record);
    }
    await batch.commit();
  });
});

const emulatorTest = (name, fn, timeout = 30000) =>
  it(name, async (ctx) => {
    if (!emulatorsReady) { ctx.skip(); return; }
    await fn();
  }, timeout);

const signInAdmin = async () => {
  const email = `agg-admin-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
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
  await signInWithEmailAndPassword(getAuth(appRef), email, 'Passw0rd!23');
};

const signInCustomer = async () => {
  const email = `agg-cust-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
  await createUserWithEmailAndPassword(getAuth(appRef), email, 'Passw0rd!23');
};

const count = async (q) => {
  const { getCountFromServer } = await import('firebase/firestore');
  const snap = await getCountFromServer(q);
  return snap.data().count;
};

const queryOf = async (...constraints) => {
  const { collection, query } = await import('firebase/firestore');
  return query(collection(getFirestore(appRef), 'orders'), ...constraints);
};

describe('P3-CP8.2.2 aggregation gate (real rules)', () => {
  emulatorTest('admin can count the whole orders collection', async () => {
    await signInAdmin();
    const { collection } = await import('firebase/firestore');
    expect(await count(collection(getFirestore(appRef), 'orders'))).toBe(10);
  });

  emulatorTest('admin can count by lifecycle status', async () => {
    await signInAdmin();
    const { where } = await import('firebase/firestore');
    expect(await count(await queryOf(where('status', '==', 'delivered')))).toBe(8);
    expect(await count(await queryOf(where('status', '==', 'pending')))).toBe(1);
    expect(await count(await queryOf(where('status', '==', 'completed')))).toBe(1);
    expect(await count(await queryOf(where('status', '==', 'shipped')))).toBe(0);
  });

  emulatorTest('two-equality: delivered + paymentMethod cod', async () => {
    await signInAdmin();
    const { where } = await import('firebase/firestore');
    expect(
      await count(await queryOf(where('status', '==', 'delivered'), where('paymentMethod', '==', 'cod')))
    ).toBe(4);
  });

  emulatorTest('three-equality: delivered + cod + collected', async () => {
    await signInAdmin();
    const { where } = await import('firebase/firestore');
    expect(
      await count(await queryOf(
        where('status', '==', 'delivered'),
        where('paymentMethod', '==', 'cod'),
        where('paymentStatus', '==', 'collected')
      ))
    ).toBe(1);
  });

  emulatorTest('three-equality: delivered + cod + unpaid', async () => {
    await signInAdmin();
    const { where } = await import('firebase/firestore');
    expect(
      await count(await queryOf(
        where('status', '==', 'delivered'),
        where('paymentMethod', '==', 'cod'),
        where('paymentStatus', '==', 'unpaid')
      ))
    ).toBe(1);
  });

  emulatorTest('loadOrderOverview scopes every COD metric to explicit COD orders', async () => {
    await signInAdmin();
    const { loadOrderOverview } = await import('./adminOverview.js');
    const overview = await loadOrderOverview();

    expect(overview.total).toBe(10);
    expect(overview.pending).toBe(1);
    expect(overview.statusCounts.delivered).toBe(8);

    expect(overview.deliveredTotal).toBe(8);
    // Explicit COD delivered: collected + unpaid + missing status + refunded.
    expect(overview.deliveredCod).toBe(4);
    expect(overview.deliveredCodCollected).toBe(1);
    expect(overview.deliveredCodUnpaid).toBe(1);
    // Missing status and unrecognized ('refunded') are unclassified.
    expect(overview.deliveredCodUnclassified).toBe(2);
    // card-collected, card-unpaid, missing method, crypto method.
    expect(overview.deliveredNonCodOrUnattributed).toBe(4);

    // Non-COD and unattributed records never inflate COD metrics.
    expect(overview.deliveredCodCollected + overview.deliveredCodUnpaid).toBeLessThan(
      overview.deliveredTotal
    );
  });

  emulatorTest('a customer cannot count all orders', async () => {
    await signInCustomer();
    const { collection } = await import('firebase/firestore');
    await expect(count(collection(getFirestore(appRef), 'orders'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  emulatorTest('unauthenticated callers cannot count orders', async () => {
    await signOut(getAuth(appRef));
    const { collection } = await import('firebase/firestore');
    await expect(count(collection(getFirestore(appRef), 'orders'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });
});
