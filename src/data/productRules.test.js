// @vitest-environment node
import { describe, it, beforeAll, beforeEach, afterAll } from 'vitest';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';

const PROJECT_ID = 'demo-test';
const EMULATOR_HOST = 'localhost';
const EMULATOR_PORT = 8080;
const EMULATOR_URL = `http://${EMULATOR_HOST}:${EMULATOR_PORT}`;

let emulatorsReady = false;
const probeEmulator = async () => {
  try { await fetch(EMULATOR_URL, { signal: AbortSignal.timeout(2000) }); return true; } catch { return false; }
};

const emulatorTest = (name, fn, timeout = 10000) =>
  it(name, async (ctx) => {
    if (!emulatorsReady) { ctx.skip(); return; }
    await fn();
  }, timeout);

const RULES = readFileSync('firestore.rules', 'utf8');

let testEnv;

const validProduct = {
  id: 'test-product-1',
  name: 'Test Product',
  description: 'A test product',
  categoryId: 'exterior',
  childId: 'wheels',
  priceMinor: 29999,
  currency: 'PKR',
  image: '/images/test.png',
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
});

describe('CP11 Product Security Rules', () => {
  emulatorTest('anyone can read products', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('products').doc('prod-1').set(validProduct);
    });
    const unauthCtx = testEnv.unauthenticatedContext();
    const db = unauthCtx.firestore();
    await assertSucceeds(db.collection('products').doc('prod-1').get());
    await unauthCtx.cleanup();
  });

  emulatorTest('authenticated user can read products', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('products').doc('prod-1').set(validProduct);
    });
    const userCtx = testEnv.authenticatedContext('user-1');
    const db = userCtx.firestore();
    await assertSucceeds(db.collection('products').doc('prod-1').get());
    await userCtx.cleanup();
  });

  emulatorTest('unauthenticated cannot create product', async () => {
    const unauthCtx = testEnv.unauthenticatedContext();
    const db = unauthCtx.firestore();
    await assertFails(db.collection('products').doc('prod-2').set(validProduct));
    await unauthCtx.cleanup();
  });

  emulatorTest('non-admin cannot create product', async () => {
    const userCtx = testEnv.authenticatedContext('user-1');
    const db = userCtx.firestore();
    await assertFails(db.collection('products').doc('prod-2').set(validProduct));
    await userCtx.cleanup();
  });

  emulatorTest('non-admin cannot update product', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('products').doc('prod-1').set(validProduct);
    });
    const userCtx = testEnv.authenticatedContext('user-1');
    const db = userCtx.firestore();
    await assertFails(db.collection('products').doc('prod-1').update({ name: 'Hacked' }));
    await userCtx.cleanup();
  });

  emulatorTest('non-admin cannot delete product', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('products').doc('prod-1').set(validProduct);
    });
    const userCtx = testEnv.authenticatedContext('user-1');
    const db = userCtx.firestore();
    await assertFails(db.collection('products').doc('prod-1').delete());
    await userCtx.cleanup();
  });

  emulatorTest('admin can create product', async () => {
    const adminCtx = testEnv.authenticatedContext('admin-1', { admin: true });
    const db = adminCtx.firestore();
    await assertSucceeds(db.collection('products').doc('prod-2').set(validProduct));
    await adminCtx.cleanup();
  });

  emulatorTest('admin can update product', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('products').doc('prod-1').set(validProduct);
    });
    const adminCtx = testEnv.authenticatedContext('admin-1', { admin: true });
    const db = adminCtx.firestore();
    await assertSucceeds(db.collection('products').doc('prod-1').update({ name: 'Updated' }));
    await adminCtx.cleanup();
  });

  emulatorTest('admin can delete product', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('products').doc('prod-1').set(validProduct);
    });
    const adminCtx = testEnv.authenticatedContext('admin-1', { admin: true });
    const db = adminCtx.firestore();
    await assertSucceeds(db.collection('products').doc('prod-1').delete());
    await adminCtx.cleanup();
  });

  emulatorTest('admin cannot create product with empty name', async () => {
    const adminCtx = testEnv.authenticatedContext('admin-1', { admin: true });
    const db = adminCtx.firestore();
    await assertFails(db.collection('products').doc('bad-1').set({ ...validProduct, name: '' }));
    await adminCtx.cleanup();
  });

  emulatorTest('admin cannot create product with negative price', async () => {
    const adminCtx = testEnv.authenticatedContext('admin-1', { admin: true });
    const db = adminCtx.firestore();
    await assertFails(db.collection('products').doc('bad-2').set({ ...validProduct, priceMinor: -1 }));
    await adminCtx.cleanup();
  });

  emulatorTest('admin cannot create product with non-integer price', async () => {
    const adminCtx = testEnv.authenticatedContext('admin-1', { admin: true });
    const db = adminCtx.firestore();
    await assertFails(db.collection('products').doc('bad-3').set({ ...validProduct, priceMinor: '29999' }));
    await adminCtx.cleanup();
  });

  emulatorTest('admin cannot create product with non-PKR currency', async () => {
    const adminCtx = testEnv.authenticatedContext('admin-1', { admin: true });
    const db = adminCtx.firestore();
    await assertFails(db.collection('products').doc('bad-4').set({ ...validProduct, currency: 'USD' }));
    await adminCtx.cleanup();
  });

  emulatorTest('admin cannot create product with invalid category', async () => {
    const adminCtx = testEnv.authenticatedContext('admin-1', { admin: true });
    const db = adminCtx.firestore();
    await assertFails(db.collection('products').doc('bad-5').set({ ...validProduct, categoryId: 'not-a-category' }));
    await adminCtx.cleanup();
  });
});
