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

const validOrder = {
  orderId: 'order-1',
  customerUid: 'cust-1',
  createdAt: 0,
  updatedAt: 0,
  status: 'pending',
  paymentMethod: 'cod',
  paymentStatus: 'unpaid',
  currency: 'PKR',
  subtotalMinor: 29999,
  totalMinor: 29999,
  items: [{ productId: 'p1', productName: 'Product 1', quantity: 1, unitPriceMinor: 29999, currency: 'PKR', lineTotalMinor: 29999 }],
  delivery: { recipientName: 'Test', phone: '03001234567', city: 'Lahore', area: 'Gulberg', address: '123 Main St' },
  idempotencyKey: 'key-1',
  statusHistory: [{ status: 'pending', at: 0, by: 'system' }],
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

describe('CP6.3.2 Order Security Rules', () => {
  emulatorTest('customer can read own order', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('orders').doc('order-1').set({ ...validOrder, customerUid: 'cust-1' });
    });
    const custCtx = testEnv.authenticatedContext('cust-1');
    const db = custCtx.firestore();
    await assertSucceeds(db.collection('orders').doc('order-1').get());
    await custCtx.cleanup();
  });

  emulatorTest('customer cannot read another customer order', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('orders').doc('order-1').set({ ...validOrder, customerUid: 'cust-1' });
    });
    const otherCtx = testEnv.authenticatedContext('cust-2');
    const db = otherCtx.firestore();
    await assertFails(db.collection('orders').doc('order-1').get());
    await otherCtx.cleanup();
  });

  emulatorTest('unauthenticated cannot read orders', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('orders').doc('order-1').set({ ...validOrder, customerUid: 'cust-1' });
    });
    const unauthCtx = testEnv.unauthenticatedContext();
    const db = unauthCtx.firestore();
    await assertFails(db.collection('orders').doc('order-1').get());
    await unauthCtx.cleanup();
  });

  emulatorTest('customer cannot create order directly', async () => {
    const custCtx = testEnv.authenticatedContext('cust-1');
    const db = custCtx.firestore();
    await assertFails(db.collection('orders').doc('order-2').set({ ...validOrder, customerUid: 'cust-1' }));
    await custCtx.cleanup();
  });

  emulatorTest('customer cannot update order directly', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('orders').doc('order-1').set({ ...validOrder, customerUid: 'cust-1' });
    });
    const custCtx = testEnv.authenticatedContext('cust-1');
    const db = custCtx.firestore();
    await assertFails(db.collection('orders').doc('order-1').update({ status: 'confirmed' }));
    await custCtx.cleanup();
  });

  emulatorTest('customer cannot delete order', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('orders').doc('order-1').set({ ...validOrder, customerUid: 'cust-1' });
    });
    const custCtx = testEnv.authenticatedContext('cust-1');
    const db = custCtx.firestore();
    await assertFails(db.collection('orders').doc('order-1').delete());
    await custCtx.cleanup();
  });

  emulatorTest('customer cannot read orderIntentments', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('orderIntentments').doc('key-1').set({ customerUid: 'cust-1', orderId: 'order-1' });
    });
    const custCtx = testEnv.authenticatedContext('cust-1');
    const db = custCtx.firestore();
    await assertFails(db.collection('orderIntentments').doc('key-1').get());
    await custCtx.cleanup();
  });

  emulatorTest('customer cannot write orderIntentments', async () => {
    const custCtx = testEnv.authenticatedContext('cust-1');
    const db = custCtx.firestore();
    await assertFails(db.collection('orderIntentments').doc('key-2').set({ customerUid: 'cust-1', orderId: 'order-2' }));
    await custCtx.cleanup();
  });
});
