import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { describe, it, beforeEach, beforeAll, afterAll } from 'vitest';

const PROJECT_ID = 'demo-test';
const EMULATOR_HOST = 'localhost';
const EMULATOR_PORT = 8080;
const EMULATOR_URL = `http://${EMULATOR_HOST}:${EMULATOR_PORT}`;

// Probe the Firestore Emulator; skip the suite when it is not running so the
// standard `npm test` stays green without the emulator suite.
let emulatorsReady = false;
const probeEmulator = async () => {
  try {
    await fetch(EMULATOR_URL, { signal: AbortSignal.timeout(2000) });
    return true;
  } catch {
    return false;
  }
};

const emulatorTest = (name, fn, timeout = 10000) =>
  it(
    name,
    async (ctx) => {
      if (!emulatorsReady) {
        ctx.skip();
        return;
      }
      await fn();
    },
    timeout
  );

const RULES = readFileSync('firestore.rules', 'utf8');

const validCartDoc = {
  schema: 'dealsonwheels.cart',
  version: 2,
  currency: 'PKR',
  uid: 'user-1',
  identityType: 'anonymous',
  itemCount: 1,
  unitCount: 2,
  totalOverflowQuantity: 0,
  unresolvedLineCount: 0,
  resolvedLineCount: 1,
  updatedAt: 0,
  syncedAt: 0,
  pendingWrites: 0,
  lastError: null,
  revision: 0,
};

const validItemDoc = {
  productId: 'parts-wheels-forged-alloy-wheels-18',
  source: 'catalog',
  name: 'Forged Alloy Wheels 18"',
  description: 'Forged alloy wheels',
  image: '/images/wheels/...',
  quantity: 2,
  overflowQuantity: 0,
  unitPrice: { currency: 'PKR', amountMinor: 29999 },
  legacyPrice: null,
  priceStatus: 'resolved',
  priceStatusDetail: 'PKR price resolved to integer paisa.',
  addedAt: 1700000000000,
  updatedAt: 0,
};

let testEnv;

beforeAll(async () => {
  emulatorsReady = await probeEmulator();
  if (!emulatorsReady) return;
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host: EMULATOR_HOST,
      port: EMULATOR_PORT,
      rules: RULES,
    },
  });
}, 30000);

afterAll(async () => {
  if (testEnv) await testEnv.cleanup();
});

beforeEach(async () => {
  if (!emulatorsReady) return;
  await testEnv.clearFirestore();
});

describe('CP5.3 Firestore Security Rules', () => {
  describe('Authentication and ownership', () => {
    emulatorTest('1. denies unauthenticated cart read', async () => {
      const context = testEnv.unauthenticatedContext();
      const db = context.firestore();
      await assertFails(db.collection('carts').doc('user-1').get());
      await context.cleanup();
    });

    emulatorTest('2. allows authenticated owner to read their own cart', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();
      await assertSucceeds(db.collection('carts').doc('user-1').set(validCartDoc));
      await assertSucceeds(db.collection('carts').doc('user-1').get());
      await context.cleanup();
    });

    emulatorTest('3. denies UID A access to UID B cart', async () => {
      const contextA = testEnv.authenticatedContext('uid-a');
      const contextB = testEnv.authenticatedContext('uid-b');
      const dbA = contextA.firestore();
      const dbB = contextB.firestore();

      const cartA = { ...validCartDoc, uid: 'uid-a' };
      await assertSucceeds(dbA.collection('carts').doc('uid-a').set(cartA));

      // UID B cannot read UID A's cart
      await assertFails(dbB.collection('carts').doc('uid-a').get());
      // UID B cannot write to UID A's cart
      await assertFails(dbB.collection('carts').doc('uid-a').set(cartA));

      await contextA.cleanup();
      await contextB.cleanup();
    });

    emulatorTest('4. keeps anonymous UID and customer UID carts isolated', async () => {
      const anonContext = testEnv.authenticatedContext('anon-123', { isAnonymous: true });
      const custContext = testEnv.authenticatedContext('cust-456', { isAnonymous: false });
      const dbAnon = anonContext.firestore();
      const dbCust = custContext.firestore();

      const anonCart = { ...validCartDoc, uid: 'anon-123', identityType: 'anonymous' };
      const custCart = { ...validCartDoc, uid: 'cust-456', identityType: 'customer' };

      await assertSucceeds(dbAnon.collection('carts').doc('anon-123').set(anonCart));
      await assertSucceeds(dbCust.collection('carts').doc('cust-456').set(custCart));

      // Anonymous cannot read customer cart
      await assertFails(dbAnon.collection('carts').doc('cust-456').get());
      // Customer cannot read anonymous cart
      await assertFails(dbCust.collection('carts').doc('anon-123').get());

      await anonContext.cleanup();
      await custContext.cleanup();
    });

    emulatorTest('9. rejects ownership spoofing (uid field != request.auth.uid)', async () => {
      const context = testEnv.authenticatedContext('uid-a');
      const db = context.firestore();

      const spoofedCart = { ...validCartDoc, uid: 'uid-b' };
      await assertFails(db.collection('carts').doc('uid-a').set(spoofedCart));
      await assertFails(db.collection('carts').doc('uid-b').set(spoofedCart));

      await context.cleanup();
    });

    emulatorTest('11. rejects client attempts to perform privileged migration', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();

      // Attempt to write to a migration/reserved collection
      await assertFails(
        db.collection('cart_migration').doc('job-1').set({ status: 'pending' })
      );
      await assertFails(
        db.collection('guest_claims').doc('claim-1').set({ anonUid: 'anon-1', custUid: 'cust-1' })
      );

      await context.cleanup();
    });
  });

  describe('Cart document validation', () => {
    emulatorTest('5. accepts valid cart document write', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();
      await assertSucceeds(db.collection('carts').doc('user-1').set(validCartDoc));
      await context.cleanup();
    });

    emulatorTest('8. rejects unexpected fields on cart document', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();

      const cartWithExtra = { ...validCartDoc, unauthorizedField: 'should-be-rejected' };
      await assertFails(db.collection('carts').doc('user-1').set(cartWithExtra));

      await context.cleanup();
    });

    emulatorTest('rejects cart with wrong schema', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();

      const badSchema = { ...validCartDoc, schema: 'other.schema' };
      await assertFails(db.collection('carts').doc('user-1').set(badSchema));

      await context.cleanup();
    });

    emulatorTest('rejects cart with wrong currency', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();

      const badCurrency = { ...validCartDoc, currency: 'USD' };
      await assertFails(db.collection('carts').doc('user-1').set(badCurrency));

      await context.cleanup();
    });

    emulatorTest('rejects cart with wrong version', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();

      const badVersion = { ...validCartDoc, version: 3 };
      await assertFails(db.collection('carts').doc('user-1').set(badVersion));

      await context.cleanup();
    });

    emulatorTest('rejects cart with invalid identityType', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();

      const badIdentity = { ...validCartDoc, identityType: 'guest' };
      await assertFails(db.collection('carts').doc('user-1').set(badIdentity));

      await context.cleanup();
    });
  });

  describe('Cart item validation', () => {
    beforeEach(async () => {
      if (!emulatorsReady) return;
      // Set up a valid cart document for each item test
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();
      await assertSucceeds(db.collection('carts').doc('user-1').set(validCartDoc));
      await context.cleanup();
    });

    emulatorTest('5. accepts valid cart item write', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();
      await assertSucceeds(
        db.collection('carts').doc('user-1').collection('items').doc('parts-wheels-forged-alloy-wheels-18').set(validItemDoc)
      );
      await context.cleanup();
    });

    emulatorTest('6. rejects quantity 0', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();
      await assertFails(
        db.collection('carts').doc('user-1').collection('items').doc('prod-1').set({ ...validItemDoc, quantity: 0 })
      );
      await context.cleanup();
    });

    emulatorTest('6. rejects negative quantity', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();
      await assertFails(
        db.collection('carts').doc('user-1').collection('items').doc('prod-1').set({ ...validItemDoc, quantity: -1 })
      );
      await context.cleanup();
    });

    emulatorTest('6. rejects fractional quantity', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();
      await assertFails(
        db.collection('carts').doc('user-1').collection('items').doc('prod-1').set({ ...validItemDoc, quantity: 1.5 })
      );
      await context.cleanup();
    });

    emulatorTest('6. rejects quantity greater than 99', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();
      await assertFails(
        db.collection('carts').doc('user-1').collection('items').doc('prod-1').set({ ...validItemDoc, quantity: 100 })
      );
      await context.cleanup();
    });

    emulatorTest('7. rejects invalid currency in unitPrice', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();
      await assertFails(
        db.collection('carts').doc('user-1').collection('items').doc('prod-1').set({
          ...validItemDoc,
          unitPrice: { currency: 'USD', amountMinor: 100 },
        })
      );
      await context.cleanup();
    });

    emulatorTest('7. rejects non-integer amountMinor', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();
      await assertFails(
        db.collection('carts').doc('user-1').collection('items').doc('prod-1').set({
          ...validItemDoc,
          unitPrice: { currency: 'PKR', amountMinor: 10.5 },
        })
      );
      await context.cleanup();
    });

    emulatorTest('7. rejects negative amountMinor', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();
      await assertFails(
        db.collection('carts').doc('user-1').collection('items').doc('prod-1').set({
          ...validItemDoc,
          unitPrice: { currency: 'PKR', amountMinor: -1 },
        })
      );
      await context.cleanup();
    });

    emulatorTest('8. rejects unexpected fields on item document', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();
      await assertFails(
        db.collection('carts').doc('user-1').collection('items').doc('prod-1').set({
          ...validItemDoc,
          unauthorizedField: 'should-be-rejected',
        })
      );
      await context.cleanup();
    });

    emulatorTest('rejects item with invalid priceStatus', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();
      await assertFails(
        db.collection('carts').doc('user-1').collection('items').doc('prod-1').set({
          ...validItemDoc,
          priceStatus: 'unknown-status',
        })
      );
      await context.cleanup();
    });

    emulatorTest('rejects item where productId does not match doc ID', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();
      await assertFails(
        db.collection('carts').doc('user-1').collection('items').doc('doc-id-1').set({
          ...validItemDoc,
          productId: 'different-product-id',
        })
      );
      await context.cleanup();
    });

    emulatorTest('rejects item where source is not catalog or legacy', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();
      await assertFails(
        db.collection('carts').doc('user-1').collection('items').doc('prod-1').set({
          ...validItemDoc,
          source: 'unknown',
        })
      );
      await context.cleanup();
    });

    emulatorTest('rejects item with missing addedAt', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();
      const { addedAt: _addedAt, ...itemWithoutAddedAt } = validItemDoc;
      await assertFails(
        db.collection('carts').doc('user-1').collection('items').doc('prod-1').set(itemWithoutAddedAt)
      );
      await context.cleanup();
    });

    emulatorTest('accepts item with null unitPrice (unresolved legacy entry)', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();
      await assertSucceeds(
        db.collection('carts').doc('user-1').collection('items').doc('__legacy__wheel-1').set({
          ...validItemDoc,
          productId: null,
          source: 'legacy',
          unitPrice: null,
          legacyPrice: '$1,200.50',
          priceStatus: 'unsupported-currency',
          priceStatusDetail: 'Legacy price uses a non-PKR symbol.',
        })
      );
      await context.cleanup();
    });
  });

  describe('Guest handoff and protected operations', () => {
    emulatorTest('10. rejects unauthorized handoff rebinding', async () => {
      const contextA = testEnv.authenticatedContext('uid-a');
      const contextB = testEnv.authenticatedContext('uid-b');
      const dbA = contextA.firestore();
      const dbB = contextB.firestore();

      const cartA = { ...validCartDoc, uid: 'uid-a' };
      // UID A creates a handoff-protected cart
      await assertSucceeds(dbA.collection('carts').doc('uid-a').set(cartA));

      // UID B cannot modify UID A's cart (rebind attempt)
      await assertFails(dbB.collection('carts').doc('uid-a').update({ uid: 'uid-b' }));

      await contextA.cleanup();
      await contextB.cleanup();
    });

    emulatorTest('11. rejects privileged migration operations from client', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();

      // Client cannot write to migration collections
      await assertFails(
        db.collection('cart_migration_jobs').doc('job-1').set({ uid: 'user-1', status: 'pending' })
      );
      await assertFails(
        db.collection('guest_cart_claims').doc('claim-1').set({ anonUid: 'anon-1', customerUid: 'cust-1' })
      );

      await context.cleanup();
    });
  });

  describe('Default deny (other application data)', () => {
    emulatorTest('12. denies access to non-cart collections', async () => {
      const context = testEnv.authenticatedContext('user-1');
      const db = context.firestore();

      // Vehicles are not in Firestore (static providers). Products are now
      // in Firestore with public read access (CP11).
      await assertSucceeds(db.collection('products').doc('prod-1').get());
      await assertFails(db.collection('vehicles').doc('veh-1').get());
      await assertFails(db.collection('admin_config').doc('settings').get());

      // Writes to any non-cart collection are denied
      await assertFails(db.collection('products').doc('prod-1').set({ name: 'test' }));
      await assertFails(db.collection('admin_config').doc('settings').set({ key: 'value' }));

      await context.cleanup();
    });

    emulatorTest('12. admin app can read/write any document (bypasses rules)', async () => {
      // Use withSecurityRulesDisabled for admin-like access
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const db = context.firestore();
        await assertSucceeds(db.collection('carts').doc('any-uid').set(validCartDoc));
        await assertSucceeds(db.collection('products').doc('prod-1').set({ name: 'Test Product' }));
      });
    });
  });
})
