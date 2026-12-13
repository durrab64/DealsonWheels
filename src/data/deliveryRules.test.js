// @vitest-environment node
/**
 * P3-CP4.2 - Firestore Rules for `settings/delivery`, tested against the real
 * `firestore.rules` file in the emulator.
 */
import { describe, it, beforeAll, beforeEach, afterAll } from 'vitest';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { serverTimestamp } from 'firebase/firestore';

const PROJECT_ID = 'demo-test';
const EMULATOR_HOST = 'localhost';
const EMULATOR_PORT = 8080;
const EMULATOR_URL = `http://${EMULATOR_HOST}:${EMULATOR_PORT}`;

let emulatorsReady = false;
const probeEmulator = async () => {
  try { await fetch(EMULATOR_URL, { signal: AbortSignal.timeout(2000) }); return true; } catch { return false; }
};

const emulatorTest = (name, fn, timeout = 15000) =>
  it(name, async (ctx) => {
    if (!emulatorsReady) { ctx.skip(); return; }
    await fn();
  }, timeout);

const RULES = readFileSync('firestore.rules', 'utf8');

let testEnv;

const validConfig = () => ({
  schema: 'dealsonwheels.delivery-config',
  version: 1,
  active: true,
  currency: 'PKR',
  feeMinor: 15000,
  coverage: {
    mode: 'allowlist',
    cities: [{ city: 'Lahore', areas: ['Gulberg'] }],
  },
  updatedAt: new Date(),
  updatedBy: 'admin-1',
});

const adminDb = () => testEnv.authenticatedContext('admin-1', { admin: true }).firestore();
const customerDb = () => testEnv.authenticatedContext('cust-1').firestore();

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

describe('P3-CP4.2 delivery configuration rules', () => {
  emulatorTest('unauthenticated read is denied', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('settings').doc('delivery').set(validConfig());
    });
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(db.collection('settings').doc('delivery').get());
  });

  emulatorTest('unauthenticated write is denied', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(db.collection('settings').doc('delivery').set(validConfig()));
  });

  emulatorTest('customer read is allowed', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('settings').doc('delivery').set(validConfig());
    });
    await assertSucceeds(customerDb().collection('settings').doc('delivery').get());
  });

  emulatorTest('customer write is denied', async () => {
    await assertFails(customerDb().collection('settings').doc('delivery').set(validConfig()));
  });

  emulatorTest('admin valid configuration write is allowed', async () => {
    await assertSucceeds(adminDb().collection('settings').doc('delivery').set(validConfig()));
  });

  emulatorTest('admin inactive draft without fee is allowed', async () => {
    const draft = validConfig();
    delete draft.feeMinor;
    draft.active = false;
    draft.coverage = { mode: 'allowlist', cities: [] };
    await assertSucceeds(adminDb().collection('settings').doc('delivery').set(draft));
  });

  emulatorTest('admin malformed envelope is denied', async () => {
    const db = adminDb();
    await assertFails(db.collection('settings').doc('delivery').set({ ...validConfig(), schema: 'wrong' }));
    await assertFails(db.collection('settings').doc('delivery').set({ ...validConfig(), version: 2 }));
    await assertFails(db.collection('settings').doc('delivery').set({ ...validConfig(), updatedBy: 'someone-else' }));
  });

  emulatorTest('invalid fee type or value is denied for an active config', async () => {
    const db = adminDb();
    await assertFails(db.collection('settings').doc('delivery').set({ ...validConfig(), feeMinor: '15000' }));
    await assertFails(db.collection('settings').doc('delivery').set({ ...validConfig(), feeMinor: -1 }));
    const noFee = validConfig();
    delete noFee.feeMinor;
    await assertFails(db.collection('settings').doc('delivery').set(noFee));
  });

  emulatorTest('an active zero fee is denied (no implicit free delivery)', async () => {
    await assertFails(
      adminDb().collection('settings').doc('delivery').set({ ...validConfig(), feeMinor: 0 })
    );
  });

  emulatorTest('serverTimestamp() satisfies updatedAt validation', async () => {
    // Verify the sentinel against the REAL rules in the emulator, not mocks.
    await assertSucceeds(
      adminDb().collection('settings').doc('delivery').set({
        ...validConfig(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  emulatorTest('wrong currency is denied', async () => {
    await assertFails(adminDb().collection('settings').doc('delivery').set({ ...validConfig(), currency: 'USD' }));
  });

  emulatorTest('active configuration with empty coverage is denied', async () => {
    await assertFails(
      adminDb().collection('settings').doc('delivery').set({
        ...validConfig(),
        coverage: { mode: 'allowlist', cities: [] },
      })
    );
  });

  emulatorTest('unknown fields are denied', async () => {
    await assertFails(
      adminDb().collection('settings').doc('delivery').set({ ...validConfig(), injected: true })
    );
  });

  emulatorTest('deletion is denied even for admins', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('settings').doc('delivery').set(validConfig());
    });
    await assertFails(adminDb().collection('settings').doc('delivery').delete());
  });

  emulatorTest('other settings documents remain denied', async () => {
    const db = adminDb();
    await assertFails(db.collection('settings').doc('other').set({ value: 1 }));
    await assertFails(db.collection('settings').doc('other').get());
  });
});
