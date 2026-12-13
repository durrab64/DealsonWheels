// @vitest-environment node
/**
 * P3-CP9 - Customer order-history pagination against the Firestore Emulator
 * with the REAL Security Rules.
 *
 * Verifies that the owner-scoped paginated query used by `useOrderHistory`
 * works with real rules, that customers cannot read another customer's
 * orders, and that unauthenticated callers are denied.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  getAuth,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';

import.meta.env.VITE_FIRESTORE_EMULATOR_HOST = '127.0.0.1';
import.meta.env.VITE_FIRESTORE_EMULATOR_PORT = '8080';
import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST = '127.0.0.1';
import.meta.env.VITE_FUNCTIONS_EMULATOR_PORT = '5001';
import.meta.env.VITE_FIREBASE_PROJECT_ID = 'demo-test';

let appRef = null;
let testEnv = null;
let emulatorsReady = false;
let customerUid = null;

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

beforeEach(async () => {
  if (!emulatorsReady) return;
  await signOut(getAuth(appRef)).catch(() => {});
  await testEnv.clearFirestore();

  const cred = await createUserWithEmailAndPassword(
    getAuth(appRef),
    `hist-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`,
    'Passw0rd!23'
  );
  customerUid = cred.user.uid;

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const batch = db.batch();
    const write = (id, data) => batch.set(db.collection('orders').doc(id), data);
    for (let i = 0; i < 3; i += 1) {
      write(`a-${i}`, {
        orderId: `A-${i}`,
        customerUid,
        status: 'pending',
        paymentStatus: 'unpaid',
        totalMinor: 1000,
        createdAt: new Date(2026, 0, 10 + i),
      });
    }
    for (let i = 0; i < 2; i += 1) {
      write(`b-${i}`, {
        orderId: `B-${i}`,
        customerUid: 'other-customer',
        status: 'pending',
        paymentStatus: 'unpaid',
        totalMinor: 1000,
        createdAt: new Date(2026, 0, 1 + i),
      });
    }
    await batch.commit();
  });
});

const emulatorTest = (name, fn, timeout = 30000) =>
  it(name, async (ctx) => {
    if (!emulatorsReady) { ctx.skip(); return; }
    await fn();
  }, timeout);

const page = async (cursor = null, size = 2) => {
  const { collection, query, where, orderBy, limit, startAfter, getDocs } =
    await import('firebase/firestore');
  const db = getFirestore(appRef);
  const constraints = [
    where('customerUid', '==', getAuth(appRef).currentUser.uid),
    orderBy('createdAt', 'desc'),
    limit(size),
  ];
  if (cursor) constraints.push(startAfter(cursor));
  const snap = await getDocs(query(collection(db, 'orders'), ...constraints));
  return snap.docs;
};

describe('P3-CP9 customer order history pagination (real rules)', () => {
  emulatorTest('paginates only the signed-in customer orders newest first', async () => {
    const first = await page();
    expect(first).toHaveLength(2);
    expect(first.map((d) => d.id)).toEqual(['a-2', 'a-1']);

    const second = await page(first[first.length - 1]);
    expect(second.map((d) => d.id)).toEqual(['a-0']);

    // No duplicates across page boundaries.
    const all = [...first, ...second].map((d) => d.id);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toEqual(['a-2', 'a-1', 'a-0']);
  });

  emulatorTest('a customer cannot query another customer orders', async () => {
    const { collection, query, where, getDocs } = await import('firebase/firestore');
    const db = getFirestore(appRef);
    await expect(
      getDocs(query(collection(db, 'orders'), where('customerUid', '==', 'other-customer')))
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  emulatorTest('unauthenticated callers cannot read orders', async () => {
    await signOut(getAuth(appRef));
    const { collection, getDocs } = await import('firebase/firestore');
    const db = getFirestore(appRef);
    await expect(getDocs(collection(db, 'orders'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });
});
