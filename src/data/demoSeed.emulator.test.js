// @vitest-environment node
/**
 * P3-CP12.2 - Local emulator demo seed integration.
 *
 * Proves that the demo seed is repeatable (no duplicates), that seeded
 * products render through the storefront catalog provider, that the demo
 * admin claim works, and that the demo delivery configuration is readable.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  getAuth,
  connectAuthEmulator,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, collection, query, where, getDocs, doc, getDoc } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';

import.meta.env.VITE_FIRESTORE_EMULATOR_HOST = '127.0.0.1';
import.meta.env.VITE_FIRESTORE_EMULATOR_PORT = '8080';
import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST = '127.0.0.1';
import.meta.env.VITE_FUNCTIONS_EMULATOR_PORT = '5001';
import.meta.env.VITE_FIREBASE_PROJECT_ID = 'demo-test';

let appRef = null;
let testEnv = null;
let emulatorsReady = false;
let demoConfig = null;
const PROJECT_ID = 'demo-test';

beforeAll(async () => {
  const probe = async (url) => {
    try { await fetch(url, { signal: AbortSignal.timeout(2000) }); return true; } catch { return false; }
  };
  const [f, a] = await Promise.all([
    probe('http://127.0.0.1:8080'),
    probe('http://127.0.0.1:9099'),
  ]);
  if (!f || !a) return;

  // The seed script talks to the emulators over REST.
  const nodeEnv = globalThis.process.env;
  nodeEnv.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
  nodeEnv.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
  nodeEnv.DEMO_PROJECT_ID = PROJECT_ID;

  const { app } = await import('../firebase/config.js');
  appRef = app;
  connectAuthEmulator(getAuth(appRef), 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(getFirestore(appRef), '127.0.0.1', 8080);
  connectFunctionsEmulator(getFunctions(appRef, 'asia-south1'), '127.0.0.1', 5001);

  const fs = await import('fs');
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules: fs.readFileSync('firestore.rules', 'utf8'),
    },
  });
  const { resolveDemoConfig } = await import('../../scripts/seed-demo-emulator.mjs');
  demoConfig = resolveDemoConfig({
    FIRESTORE_EMULATOR_HOST: nodeEnv.FIRESTORE_EMULATOR_HOST,
    FIREBASE_AUTH_EMULATOR_HOST: nodeEnv.FIREBASE_AUTH_EMULATOR_HOST,
    DEMO_PROJECT_ID: PROJECT_ID,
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
  const { invalidateManagedProductsCache } = await import(
    '../data/providers/catalog/managedProvider.js'
  );
  invalidateManagedProductsCache();
});

const emulatorTest = (name, fn, timeout = 60000) =>
  it(name, async (ctx) => {
    if (!emulatorsReady) { ctx.skip(); return; }
    await fn();
  }, timeout);

describe('P3-CP12.2 demo seed', () => {
  emulatorTest('seeds twice without duplicates and feeds the storefront catalog', async () => {
    const { seedDemoData } = await import('../../scripts/seed-demo-emulator.mjs');
    const first = await seedDemoData(demoConfig);
    const second = await seedDemoData(demoConfig);
    expect(second.adminUid).toBe(first.adminUid);
    expect(second.customerUid).toBe(first.customerUid);

    const { getManagedProducts } = await import('../data/providers/catalog/managedProvider.js');
    const { products } = await getManagedProducts();
    expect(products.map((p) => p.id).sort()).toEqual(['demo-product-1', 'demo-product-2']);
    expect(products.every((p) => Number.isSafeInteger(p.priceMinor))).toBe(true);
  });

  emulatorTest('demo admin has the admin claim and can read the delivery config', async () => {
    const { seedDemoData, DEMO_ADMIN, DEMO_DELIVERY_FEE_MINOR } = await import(
      '../../scripts/seed-demo-emulator.mjs'
    );
    await seedDemoData(demoConfig);

    const cred = await signInWithEmailAndPassword(
      getAuth(appRef),
      DEMO_ADMIN.email,
      DEMO_ADMIN.password
    );
    const token = await cred.user.getIdTokenResult();
    expect(token.claims.admin).toBe(true);

    const snap = await getDoc(doc(getFirestore(appRef), 'settings', 'delivery'));
    expect(snap.exists()).toBe(true);
    expect(snap.data().active).toBe(true);
    expect(snap.data().feeMinor).toBe(DEMO_DELIVERY_FEE_MINOR);
  });

  emulatorTest('demo customer owns the synthetic orders', async () => {
    const { seedDemoData, DEMO_CUSTOMER } = await import('../../scripts/seed-demo-emulator.mjs');
    const { customerUid } = await seedDemoData(demoConfig);

    await signInWithEmailAndPassword(
      getAuth(appRef),
      DEMO_CUSTOMER.email,
      DEMO_CUSTOMER.password
    );

    const snap = await getDocs(
      query(
        collection(getFirestore(appRef), 'orders'),
        where('customerUid', '==', customerUid)
      )
    );
    const statuses = snap.docs.map((d) => d.data().status).sort();
    expect(statuses).toEqual(['completed', 'delivered', 'pending']);
  });
});
