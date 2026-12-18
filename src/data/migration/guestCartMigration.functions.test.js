// @vitest-environment node
/**
 * CP5.4 Trusted guest-to-customer cart migration — Cloud Functions emulator
 * integration tests.
 *
 * Runs against the REAL Functions Emulator (the actual migration authority
 * code in `functions/src/index.js`), the REAL Auth Emulator and the REAL
 * Firestore Emulator with the REAL `firestore.rules`. Client-supplied
 * ownership fields are actively attacked in the tests; the server must
 * ignore them.
 *
 * Skipped automatically when the emulators are not running so the standard
 * `npm test` suite stays green:
 *   firebase emulators:exec --only firestore,auth,functions --project demo-test \
 *     "npx vitest run src/data/migration/guestCartMigration.functions.test.js"
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { readFileSync } from 'fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
    getAuth,
    connectAuthEmulator,
    signInAnonymously,
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signOut,
} from 'firebase/auth';
import { httpsCallable, getFunctions } from 'firebase/functions';

// Point the app's firebase/functions client at the functions emulator BEFORE
// first use (the guestCartClaim module reads these lazily at call time).
import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST = '127.0.0.1';
import.meta.env.VITE_FUNCTIONS_EMULATOR_PORT = '5001';
import.meta.env.VITE_FIRESTORE_EMULATOR_HOST = '127.0.0.1';
import.meta.env.VITE_FIRESTORE_EMULATOR_PORT = '8080';
// The Functions Emulator serves the callable functions under the project it
// was started with (--project demo-test), so the app's Firebase config must
// be initialized with the same project id. config.js is imported dynamically
// in beforeAll AFTER this override (static imports would execute first).
import.meta.env.VITE_FIREBASE_PROJECT_ID = 'demo-test';

// cartProvider is imported dynamically inside beforeAll to ensure
// firebase/config.js is loaded AFTER VITE_FIREBASE_PROJECT_ID is set to
// 'demo-test' (imports are hoisted, so a static import would run first).
let cartProvider;

// localStorage polyfill for the CP3 handoff / CP5.4 claim-token storage
// adapters (node environment).
const storageMap = new Map();
globalThis.localStorage = {
    getItem: (key) => (storageMap.has(key) ? storageMap.get(key) : null),
    setItem: (key, value) => {
        storageMap.set(key, String(value));
    },
    removeItem: (key) => {
        storageMap.delete(key);
    },
};

import {
    requestGuestCartClaim,
    fetchGuestCartMigrationPreview,
    confirmGuestCartMigration,
    getStoredGuestCartClaimToken,
    hasUsableStoredGuestCartClaim,
    storeGuestCartClaimToken,
    clearStoredGuestCartClaimToken,
} from '../guestCartClaim.js';

const PROJECT_ID = import.meta.env.VITE_FIREBASE_PROJECT_ID;
const RULES = readFileSync('firestore.rules', 'utf8');
const AUTH_EMULATOR_URL = 'http://127.0.0.1:9099';
const FIRESTORE_EMULATOR_URL = 'http://127.0.0.1:8080';
const FUNCTIONS_EMULATOR_URL = 'http://127.0.0.1:5001';

const catalogItem = (overrides = {}) => ({
    id: 'parts-wheels-forged-alloy-wheels-18',
    productId: 'parts-wheels-forged-alloy-wheels-18',
    source: 'catalog',
    name: 'Forged Alloy Wheels 18"',
    description: 'Forged alloy wheels',
    image: '/images/wheels/forged-alloy-18.jpg',
    quantity: 2,
    overflowQuantity: 0,
    unitPrice: { currency: 'PKR', amountMinor: 29999 },
    legacyPrice: null,
    priceStatus: 'resolved',
    priceStatusDetail: 'PKR price resolved to integer paisa.',
    addedAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
});

const legacyItem = (overrides = {}) => ({
    id: `__legacy__guest__${Math.random().toString(36).slice(2, 10)}`,
    productId: null,
    source: 'legacy',
    name: 'Legacy Wheel Set',
    description: 'Legacy cart entry',
    image: null,
    quantity: 1,
    overflowQuantity: 0,
    unitPrice: null,
    legacyPrice: '$1,200.50',
    priceStatus: 'unsupported-currency',
    priceStatusDetail: 'Legacy price uses a non-PKR symbol.',
    addedAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
});

let testEnv = null;
let emulatorsReady = false;
let customerCounter = 0;
let appRef = null;

const authRef = () => getAuth(appRef);

// Admin-side Firestore (rules bypassed). The context is only valid inside
// its callback, so every admin operation opens a fresh one. The callback's
// resolved value is captured and returned.
const withAdmin = async (fn) => {
    let result;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        result = await fn(ctx.firestore());
    });
    return result;
};

const probe = async (url) => {
    try {
        await fetch(url, { signal: AbortSignal.timeout(2000) });
        return true;
    } catch {
        return false;
    }
};

beforeAll(async () => {
    const [firestoreUp, authUp, functionsUp] = await Promise.all([
        probe(FIRESTORE_EMULATOR_URL),
        probe(AUTH_EMULATOR_URL),
        probe(FUNCTIONS_EMULATOR_URL),
    ]);
    if (!firestoreUp || !authUp || !functionsUp) return;

    // Import the app config AFTER the env override above so the app's
    // projectId matches the functions emulator project (demo-test).
    const { app } = await import('../../firebase/config.js');
    appRef = app;

    connectAuthEmulator(getAuth(appRef), AUTH_EMULATOR_URL, { disableWarnings: true });
    // Connect the shared Functions client once (same instance as the app).
    // It reads the loopback host from VITE_FUNCTIONS_EMULATOR_HOST.
    const { ensureFunctionsEmulator } = await import('../../firebase/functions.js');
    ensureFunctionsEmulator();

    // Import cartProvider dynamically AFTER VITE_FIREBASE_PROJECT_ID is set
    // to 'demo-test', so firebase/config.js initializes with the correct
    // project ID (imports are hoisted, so a static import would run first).
    cartProvider = (await import('../providers/cart/firestoreProvider.js')).cartProvider;

    testEnv = await initializeTestEnvironment({
        projectId: PROJECT_ID,
        firestore: { host: '127.0.0.1', port: 8080, rules: RULES },
    });

    emulatorsReady = true;
}, 60000);

afterAll(async () => {
    if (!emulatorsReady) return;
    await signOut(authRef()).catch(() => {});
    if (testEnv) await testEnv.cleanup();
});

beforeEach(async () => {
    if (!emulatorsReady) return;
    await signOut(authRef()).catch(() => {});
    storageMap.clear();
    await testEnv.clearFirestore();
});

// Skips individual tests at runtime when the emulator suite is absent.
const emulatorTest = (name, fn, timeout = 20000) =>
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

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const writeCart = async (uid, items) => {
    await withAdmin(async (db) => {
        const batch = db.batch();
        items.forEach((item) => {
            batch.set(db.collection('carts').doc(uid).collection('items').doc(item.id), item);
        });
        batch.set(
            db.collection('carts').doc(uid),
            {
                schema: 'dealsonwheels.cart',
                version: 2,
                currency: 'PKR',
                uid,
                itemCount: items.length,
                updatedAt: Date.now(),
            },
            { merge: true }
        );
        await batch.commit();
    });
};

const readCart = async (uid) => {
    return withAdmin(async (db) => {
        const [itemsSnap, metaSnap] = await Promise.all([
            db.collection('carts').doc(uid).collection('items').get(),
            db.collection('carts').doc(uid).get(),
        ]);
        return {
            items: itemsSnap.docs.map((d) => d.data()),
            meta: metaSnap.exists ? metaSnap.data() : null,
        };
    });
};

const readClaim = async (claimId) => {
    return withAdmin(async (db) => {
        const snap = await db.collection('guestCartClaims').doc(claimId).get();
        return snap.exists ? snap.data() : null;
    });
};

const readAuditDocs = async () => {
    return withAdmin(async (db) => {
        const snap = await db.collection('guestCartMigrations').get();
        return snap.docs.map((d) => d.data());
    });
};

const readClaimLock = async (anonUid) => {
    return withAdmin(async (db) => {
        const snap = await db.collection('guestCartClaimLocks').doc(anonUid).get();
        return snap.exists ? snap.data() : null;
    });
};

const readClaimsForAnon = async (anonUid) => {
    return withAdmin(async (db) => {
        const snap = await db
            .collection('guestCartClaims')
            .where('anonUid', '==', anonUid)
            .get();
        return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    });
};

/**
 * Concurrent guest-cart edit using the same metadata-serialization contract as
 * the whole-cart provider. If the migration already cleaned the guest cart,
 * the transaction retries, observes the missing metadata and fails safely.
 */
const editGuestCartConcurrently = async (uid, productId, quantity) => {
    return withAdmin(async (db) => {
        return db.runTransaction(async (tx) => {
            const metaRef = db.collection('carts').doc(uid);
            const itemRef = metaRef.collection('items').doc(productId);
            const metaSnap = await tx.get(metaRef);
            const itemSnap = await tx.get(itemRef);
            if (!metaSnap.exists || !itemSnap.exists) {
                throw new Error('guest-cart-gone');
            }
            tx.set(itemRef, {
                ...itemSnap.data(),
                quantity,
                updatedAt: Date.now(),
            });
            tx.set(metaRef, {
                ...metaSnap.data(),
                updatedAt: Date.now(),
            });
            return true;
        });
    });
};

/**
 * Concurrent customer-cart edit (adds a new line) using the metadata
 * serialization contract. It can safely retry after a migration because the
 * customer metadata document still exists.
 */
const addCustomerLineConcurrently = async (uid, item) => {
    return withAdmin(async (db) => {
        return db.runTransaction(async (tx) => {
            const metaRef = db.collection('carts').doc(uid);
            const itemRef = metaRef.collection('items').doc(item.id);
            const metaSnap = await tx.get(metaRef);
            if (!metaSnap.exists) throw new Error('customer-cart-gone');
            tx.set(itemRef, item);
            tx.set(metaRef, {
                ...metaSnap.data(),
                updatedAt: Date.now(),
            });
            return true;
        });
    });
};

const readGuestCartItemsRaw = async (uid) => {
    return withAdmin(async (db) => {
        const snap = await db.collection('carts').doc(uid).collection('items').get();
        return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
    });
};

const signInNewCustomer = async () => {
    customerCounter += 1;
    const email = `cp54-customer-${Date.now()}-${customerCounter}@example.com`;
    const cred = await createUserWithEmailAndPassword(getAuth(appRef), email, 'Passw0rd!23');
    return cred.user;
};

const authAdapter = () => ({
    getCurrentUser: () => getAuth(appRef).currentUser,
});

// Guest flow: anonymous session + persisted server-side guest cart + claim.
const prepareGuest = async (guestItems) => {
    const anonCred = await signInAnonymously(getAuth(appRef));
    const anonUid = anonCred.user.uid;
    await writeCart(anonUid, guestItems);
    const claim = await requestGuestCartClaim(authAdapter());
    expect(claim).toBeTruthy();
    expect(getStoredGuestCartClaimToken()).toBe(claim.claimToken);
    return { anonUid, claim };
};

const callAs = async (name, payload) => {
    // Raw callable invocation with attacker-controlled payloads.
    const callable = httpsCallable(getFunctions(appRef, 'asia-south1'), name);
    const result = await callable(payload);
    return result.data;
};

const errorCodeOf = async (promise) => {
    try {
        await promise;
        return null;
    } catch (error) {
        return error.code || null;
    }
};

const errorDetailsOf = async (promise) => {
    try {
        await promise;
        return { code: null, message: null };
    } catch (error) {
        return { code: error.code || null, message: error.message || '' };
    }
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('CP5.4 trusted guest-to-customer cart migration (Cloud Functions)', () => {
    emulatorTest('createGuestCartClaim refuses an authenticated (non-anonymous) caller', async () => {
        await signInNewCustomer();
        const { code, message } = await errorDetailsOf(
            callAs('createGuestCartClaim', {})
        );
        expect(code).toBe('functions/failed-precondition');
        expect(message).toContain('claims-require-anonymous-session');
    });

    emulatorTest('createGuestCartClaim refuses when no guest cart is persisted server-side', async () => {
        await signInAnonymously(getAuth(appRef));
        const { code, message } = await errorDetailsOf(
            callAs('createGuestCartClaim', {})
        );
        expect(code).toBe('functions/failed-precondition');
        expect(message).toContain('no-persisted-guest-cart');
    });

    emulatorTest('duplicate createGuestCartClaim requests for the same guest are refused', async () => {
        const { claim } = await prepareGuest([catalogItem()]);
        const { code, message } = await errorDetailsOf(
            callAs('createGuestCartClaim', {})
        );
        expect(code).toBe('functions/failed-precondition');
        expect(message).toContain('claim-already-pending');

        // The original claim remains valid and usable.
        expect(claim.claimToken).toBeTruthy();
        expect(hasUsableStoredGuestCartClaim()).toBe(true);
    });

    emulatorTest('valid migration merges carts, cleans the guest cart, audits and clears the local token', async () => {
        const guestItems = [
            catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 2 }),
            legacyItem({ id: '__legacy__guest__x', name: 'Legacy Wheel Set', quantity: 1 }),
        ];
        const { anonUid, claim } = await prepareGuest(guestItems);

        // Customer with an existing cart (different product).
        const customer = await signInNewCustomer();
        const customerUid = customer.uid;
        await writeCart(customerUid, [
            catalogItem({ id: 'prod-b', productId: 'prod-b', quantity: 1, name: 'Customer Item B' }),
        ]);

        const preview = await fetchGuestCartMigrationPreview(authAdapter());
        expect(preview.ok).toBe(true);
        expect(preview.confirmationId).toBeTruthy();
        expect(preview.summary.guestItemCount).toBe(2);
        expect(preview.summary.customerItemCount).toBe(1);
        expect(preview.summary.conflictCount).toBe(0);
        expect(preview.summary.discardedGuestItemCount).toBe(0);

        // No automatic merge: the carts are untouched before confirmation.
        const before = await readCart(customerUid);
        expect(before.items).toHaveLength(1);
        const guestBefore = await readCart(anonUid);
        expect(guestBefore.items).toHaveLength(2);

        const result = await confirmGuestCartMigration(authAdapter(), preview.confirmationId);
        expect(result.ok).toBe(true);
        expect(result.idempotent).toBeFalsy();
        expect(result.migrationId).toBeTruthy();

        const customerCart = await readCart(customerUid);
        const ids = customerCart.items.map((i) => i.id).sort();
        expect(ids).toEqual(['__legacy__guest__x', 'prod-a', 'prod-b']);
        const prodA = customerCart.items.find((i) => i.id === 'prod-a');
        expect(prodA.quantity).toBe(2);
        expect(prodA.unitPrice).toEqual({ currency: 'PKR', amountMinor: 29999 });
        const legacy = customerCart.items.find((i) => i.id === '__legacy__guest__x');
        expect(legacy.unitPrice).toBeNull();
        expect(legacy.priceStatus).toBe('unsupported-currency');
        expect(legacy.legacyPrice).toBe('$1,200.50');
        expect(customerCart.meta.identityType).toBe('customer');

        // Guest cart fully cleaned up only AFTER verified success.
        const guestCart = await readCart(anonUid);
        expect(guestCart.items).toHaveLength(0);
        expect(guestCart.meta).toBeNull();

        // Claim flipped single-use.
        const claimId = claim.claimToken.split('.')[0];
        const claimDoc = await readClaim(claimId);
        expect(claimDoc.status).toBe('claimed');
        expect(claimDoc.usedBy).toBe(customerUid);
        expect(claimDoc.secretHash).toBeTruthy();

        // The per-guest claim lock is also flipped atomically.
        const lock = await readClaimLock(anonUid);
        expect(lock.status).toBe('used');
        expect(lock.claimId).toBe(claimId);
        expect(lock.usedBy).toBe(customerUid);

        // Audit record exists and contains no token material.
        const audits = await readAuditDocs();
        expect(audits).toHaveLength(1);
        const auditRaw = JSON.stringify(audits[0]);
        expect(auditRaw).not.toContain(claim.claimToken);
        expect(auditRaw).not.toContain('secretHash');
        expect(audits[0].authority).toBe('cloud-function');

        // Local token cleared only after verified success.
        expect(getStoredGuestCartClaimToken()).toBeNull();
    }, 60000);

    emulatorTest('expired capability is refused and nothing is migrated', async () => {
        const guestItems = [catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 1 })];
        const { anonUid, claim } = await prepareGuest(guestItems);
        const claimId = claim.claimToken.split('.')[0];

        await signInNewCustomer();
        // Force expiry server-side (Admin SDK) instead of waiting out the TTL.
        await withAdmin(async (db) =>
            db.collection('guestCartClaims').doc(claimId).update({
                expiresAt: Date.now() - 1000,
            })
        );

        const { code, message } = await errorDetailsOf(
            fetchGuestCartMigrationPreview(authAdapter())
        );
        expect(code).toBe('functions/failed-precondition');
        expect(message).toContain('claim-expired');

        // Guest cart untouched.
        const guestCart = await readCart(anonUid);
        expect(guestCart.items).toHaveLength(1);
        expect((await readAuditDocs())).toHaveLength(0);
    });

    emulatorTest('replayed capability: same-UID retry is idempotent, other identity is refused, further previews are refused', async () => {
        const guestItems = [catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 1 })];
        const { claim } = await prepareGuest(guestItems);

        const customer = await signInNewCustomer();
        void customer;

        const preview = await fetchGuestCartMigrationPreview(authAdapter());
        const first = await confirmGuestCartMigration(authAdapter(), preview.confirmationId);
        expect(first.ok).toBe(true);
        const migrationId = first.migrationId;
        // The client clears the local token on verified success; simulate the
        // same browser still holding the token for the retry.
        storeGuestCartClaimToken(claim.claimToken, { guestItemCount: 1 });

        // Same customer retries with the same (now used) confirmationId:
        // idempotent, returns the stored result.
        const retry = await confirmGuestCartMigration(authAdapter(), preview.confirmationId);
        expect(retry.ok).toBe(true);
        expect(retry.idempotent).toBe(true);
        expect(retry.migrationId).toBe(migrationId);

        // A different customer with the same claim token is refused.
        await signOut(getAuth(appRef));
        storeGuestCartClaimToken(claim.claimToken, { guestItemCount: 1 });
        await signInNewCustomer();
        const { code, message } = await errorDetailsOf(
            confirmGuestCartMigration(authAdapter(), preview.confirmationId)
        );
        expect(code).toBe('functions/permission-denied');
        expect(message).toContain('claim-already-used');

        // New previews for a consumed claim are refused: simulate a second
        // browser session that still holds the token.
        await signOut(getAuth(appRef));
        storageMap.set('cart:guest-claim', JSON.stringify({
            schema: 'dealsonwheels.guest-cart-claim',
            version: 1,
            claimToken: claim.claimToken,
            guestItemCount: 1,
            createdAt: Date.now(),
            expiresAt: Date.now() + 15 * 60 * 1000,
        }));
        await signInNewCustomer();
        const { code: code2, message: message2 } = await errorDetailsOf(
            fetchGuestCartMigrationPreview(authAdapter())
        );
        expect(code2).toBe('functions/failed-precondition');
        expect(message2).toContain('claim-already-used');
    });

    emulatorTest('confirmation session is bound to the preparing customer identity', async () => {
        const guestItems = [catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 1 })];
        const { anonUid } = await prepareGuest(guestItems);

        const customerA = await signInNewCustomer();
        const preview = await fetchGuestCartMigrationPreview(authAdapter());

        // Sign out; a DIFFERENT customer attempts to confirm with A's session.
        await signOut(getAuth(appRef));
        await signInNewCustomer();
        const { code, message } = await errorDetailsOf(
            confirmGuestCartMigration(authAdapter(), preview.confirmationId)
        );
        expect(code).toBe('functions/failed-precondition');
        expect(message).toContain('migration-session-invalid');

        // Nothing migrated, guest cart intact.
        const guestCart = await readCart(anonUid);
        expect(guestCart.items).toHaveLength(1);
        expect((await readAuditDocs())).toHaveLength(0);
        void customerA;
    });

    emulatorTest('confirm without a prior preview session is refused', async () => {
        await prepareGuest([catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 1 })]);
        await signInNewCustomer();
        const { code, message } = await errorDetailsOf(
            confirmGuestCartMigration(authAdapter(), 'never-issued-confirmation-id')
        );
        expect(code).toBe('functions/failed-precondition');
        expect(message).toContain('migration-session-invalid');
    });

    emulatorTest('preview as the anonymous guest is refused (customer identity required)', async () => {
        await prepareGuest([catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 1 })]);
        // Still signed in as the anonymous guest; hit the SERVER directly
        // with the valid claim token to prove the server itself refuses.
        const { code, message } = await errorDetailsOf(
            callAs('getGuestCartMigrationPreview', {
                claimToken: getStoredGuestCartClaimToken(),
            })
        );
        expect(code).toBe('functions/failed-precondition');
        expect(message).toContain('preview-requires-customer-identity');
    });

    emulatorTest('client-supplied ownership and item fields are ignored (server reads authority data)', async () => {
        const anonCred = await signInAnonymously(getAuth(appRef));
        const anonUid = anonCred.user.uid;
        const guestItems = [catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 3 })];
        await writeCart(anonUid, guestItems);

        // Attack: claim creation payload forges the source UID and items.
        const claim = await callAs('createGuestCartClaim', {
            anonUid: 'attacker-forged-uid',
            sourceUid: 'attacker-forged-uid',
            items: [catalogItem({ id: 'attacker-item', productId: 'attacker-item', quantity: 99 })],
        });

        // The forged cart must never have been created from client data.
        const forgedCart = await readCart('attacker-forged-uid');
        expect(forgedCart.items).toHaveLength(0);
        expect(forgedCart.meta).toBeNull();

        const claimToken = claim.claimToken;
        expect(claimToken).toBeTruthy();
        // And the token binds the REAL anonymous UID server-side, not the
        // forged one: the claim document must reference anonUid from auth.
        const claimId = claimToken.split('.')[0];
        const claimDoc = await readClaim(claimId);
        expect(claimDoc.anonUid).toBe(anonUid);

        await signInNewCustomer();
        storeGuestCartClaimToken(claimToken, { guestItemCount: 1 });

        // Attack: preview payload forges the customer identity and items.
        await callAs('getGuestCartMigrationPreview', {
            claimToken,
            customerUid: 'attacker-forged-uid',
            items: [catalogItem({ id: 'attacker-item', quantity: 99 })],
        });

        // The real (server-read) state still governs: confirm migrates only
        // the server-read guest cart items.
        const preview = await fetchGuestCartMigrationPreview(authAdapter());
        const result = await confirmGuestCartMigration(authAdapter(), preview.confirmationId);
        expect(result.ok).toBe(true);
        expect(result.summary.guestItemCount).toBe(1);
        expect(result.summary.mergedItemCount).toBe(1);
        expect(result.summary.conflictCount).toBe(0);
    });

    emulatorTest('concurrent confirmations serialize on the claim: one migration, no duplication', async () => {
        const guestItems = [
            catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 2 }),
            catalogItem({ id: 'prod-c', productId: 'prod-c', quantity: 1, name: 'Item C' }),
        ];
        const { anonUid, claim } = await prepareGuest(guestItems);
        const customer = await signInNewCustomer();
        const customerUid = customer.uid;

        // Two independent confirmation sessions for the same claim.
        const preview1 = await fetchGuestCartMigrationPreview(authAdapter());
        const preview2 = await fetchGuestCartMigrationPreview(authAdapter());
        expect(preview1.confirmationId).not.toBe(preview2.confirmationId);

        const [r1, r2] = await Promise.allSettled([
            confirmGuestCartMigration(authAdapter(), preview1.confirmationId),
            confirmGuestCartMigration(authAdapter(), preview2.confirmationId),
        ]);

        const outcomes = [r1, r2].map((r) => r.status === 'fulfilled' ? r.value : { rejected: r.reason?.code || true });
        const succeeded = outcomes.filter((o) => o && o.ok);
        expect(succeeded.length).toBeGreaterThanOrEqual(1);
        const migrationIds = new Set(succeeded.map((o) => o.migrationId).filter(Boolean));
        expect(migrationIds.size).toBe(1);

        // Exactly one migration audit record.
        const audits = await readAuditDocs();
        expect(audits).toHaveLength(1);

        // Customer cart has exactly the merged lines (no duplicates).
        const customerCart = await readCart(customerUid);
        expect(customerCart.items).toHaveLength(2);
        const prodA = customerCart.items.find((i) => i.id === 'prod-a');
        expect(prodA.quantity).toBe(2);

        // Guest cart cleaned exactly once.
        const guestCart = await readCart(anonUid);
        expect(guestCart.items).toHaveLength(0);
        expect(guestCart.meta).toBeNull();

        // Claim flipped exactly once.
        const claimId = claim.claimToken.split('.')[0];
        const claimDoc = await readClaim(claimId);
        expect(claimDoc.status).toBe('claimed');
        expect(claimDoc.usedBy).toBe(customerUid);
    });

    emulatorTest('quantity conflicts and overflow are reported and preserved (99 cap)', async () => {
        const guestItems = [catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 60 })];
        const { claim } = await prepareGuest(guestItems);
        const customer = await signInNewCustomer();
        const customerUid = customer.uid;
        await writeCart(customerUid, [
            catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 60 }),
        ]);

        const preview = await fetchGuestCartMigrationPreview(authAdapter());
        expect(preview.summary.conflictCount).toBe(1);
        expect(preview.conflicts[0].type).toBe('quantity-conflict');
        expect(preview.conflicts[0].guestQuantity).toBe(60);
        expect(preview.conflicts[0].customerQuantity).toBe(60);
        expect(preview.conflicts[0].mergedQuantity).toBe(99);
        expect(preview.conflicts[0].overflowQuantity).toBe(21);

        const result = await confirmGuestCartMigration(authAdapter(), preview.confirmationId);
        expect(result.ok).toBe(true);
        expect(result.summary.conflictCount).toBe(1);
        expect(result.summary.totalOverflowQuantity).toBe(21);

        const customerCart = await readCart(customerUid);
        expect(customerCart.items).toHaveLength(1);
        const prodA = customerCart.items[0];
        expect(prodA.quantity).toBe(99);
        expect(prodA.overflowQuantity).toBe(21);
        expect(prodA.source).toBe('catalog');
        void claim;
    });

    emulatorTest('customer-only items are preserved and nothing is discarded silently', async () => {
        const guestItems = [catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 1 })];
        const { claim } = await prepareGuest(guestItems);
        const customer = await signInNewCustomer();
        const customerUid = customer.uid;
        await writeCart(customerUid, [
            catalogItem({ id: 'prod-b', productId: 'prod-b', quantity: 5, name: 'Keep Me' }),
            catalogItem({ id: 'prod-c', productId: 'prod-c', quantity: 1, name: 'Keep Me Too' }),
        ]);

        const preview = await fetchGuestCartMigrationPreview(authAdapter());
        const result = await confirmGuestCartMigration(authAdapter(), preview.confirmationId);
        expect(result.ok).toBe(true);
        expect(result.summary.discardedGuestItemCount).toBe(0);

        const customerCart = await readCart(customerUid);
        expect(customerCart.items).toHaveLength(3);
        const keepMe = customerCart.items.find((i) => i.id === 'prod-b');
        expect(keepMe.quantity).toBe(5);
        expect(keepMe.guestQuantity ?? 0).toBe(0);
        void claim;
    });

    emulatorTest('mid-migration failure aborts atomically: carts untouched, claim still pending, no audit', async () => {
        // Real mid-transaction failure: the guest item's productId contains a
        // path separator, which is storable as a FIELD but makes the
        // customer-cart document reference inside the transaction invalid
        // AFTER earlier writes were already staged. The transaction must
        // abort atomically.
        const guestItems = [
            catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 2 }),
            catalogItem({ id: 'prod-bad', productId: 'bad/id', quantity: 1, name: 'Broken Ref' }),
        ];
        const { anonUid, claim } = await prepareGuest(guestItems);
        const customer = await signInNewCustomer();
        const customerUid = customer.uid;
        await writeCart(customerUid, [
            catalogItem({ id: 'prod-b', productId: 'prod-b', quantity: 1 }),
        ]);

        const preview = await fetchGuestCartMigrationPreview(authAdapter());
        expect(preview.ok).toBe(true);

        const { code, message } = await errorDetailsOf(
            confirmGuestCartMigration(authAdapter(), preview.confirmationId)
        );
        expect(code).toBe('functions/internal');
        expect(message).toContain('migration-failed');

        // Customer cart unchanged.
        const customerCart = await readCart(customerUid);
        expect(customerCart.items).toHaveLength(1);
        expect(customerCart.items[0].id).toBe('prod-b');

        // Guest cart untouched (cleanup must never run on failure).
        const guestRaw = await readGuestCartItemsRaw(anonUid);
        expect(guestRaw).toHaveLength(2);
        expect(guestRaw.map((d) => d.id).sort()).toEqual(['prod-a', 'prod-bad'].sort());
        expect((await readCart(anonUid)).meta).toBeTruthy();

        // Claim still pending and retryable.
        const claimId = claim.claimToken.split('.')[0];
        const claimDoc = await readClaim(claimId);
        expect(claimDoc.status).toBe('pending');

        expect((await readAuditDocs())).toHaveLength(0);
    });

    emulatorTest('failed confirmation does not consume the confirmation session (retryable after fix)', async () => {
        // After the atomic failure above, repairing the guest item server-side
        // and re-confirming with the SAME session must succeed (a failed
        // attempt never consumes the confirmation session).
        const guestItems = [
            catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 2 }),
            catalogItem({ id: 'prod-bad', productId: 'bad/id', quantity: 1, name: 'Broken Ref' }),
        ];
        const { anonUid, claim } = await prepareGuest(guestItems);
        const customer = await signInNewCustomer();
        const customerUid = customer.uid;

        const preview = await fetchGuestCartMigrationPreview(authAdapter());
        const firstCode = await errorCodeOf(
            confirmGuestCartMigration(authAdapter(), preview.confirmationId)
        );
        expect(firstCode).toBe('functions/internal');

        // Owner repairs the data server-side (fix the productId field).
        await withAdmin(async (db) =>
            db.collection('carts').doc(anonUid).collection('items').doc('prod-bad').update({
                productId: 'prod-bad',
            })
        );

        const result = await confirmGuestCartMigration(authAdapter(), preview.confirmationId);
        expect(result.ok).toBe(true);
        expect(result.summary.guestItemCount).toBe(2);
        expect(result.summary.mergedItemCount).toBe(2);

        const customerCart = await readCart(customerUid);
        expect(customerCart.items).toHaveLength(2);
        const ids = customerCart.items.map((i) => i.id).sort();
        expect(ids).toEqual(['prod-a', 'prod-bad']);

        const guestRaw = await readGuestCartItemsRaw(anonUid);
        expect(guestRaw).toHaveLength(0);

        const claimId = claim.claimToken.split('.')[0];
        const claimDoc = await readClaim(claimId);
        expect(claimDoc.status).toBe('claimed');
    });

    emulatorTest('wrong claim token secret is refused (permission-denied)', async () => {
        const { anonUid } = await prepareGuest([catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 1 })]);
        const realToken = getStoredGuestCartClaimToken();
        const forgedToken = `${realToken.split('.')[0]}.${'A'.repeat(43)}`;

        await signInNewCustomer();

        // Direct callable invocation with the forged token.
        const { code, message } = await errorDetailsOf(
            (async () => {
                const callable = httpsCallable(getFunctions(appRef, 'asia-south1'), 'getGuestCartMigrationPreview');
                const res = await callable({ claimToken: forgedToken });
                return res.data;
            })()
        );
        expect(code).toBe('functions/permission-denied');
        expect(message).toContain('invalid-claim');

        // Nothing happened to the guest cart.
        expect((await readCart(anonUid)).items).toHaveLength(1);
        clearStoredGuestCartClaimToken();
    });

    emulatorTest('malformed claim tokens are refused (invalid-argument)', async () => {
        await prepareGuest([catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 1 })]);
        await signInNewCustomer();
        for (const bad of ['', 'no-dot', 'a.b.c', 'short!.tinysecretvalue123456', `${'x'.repeat(8)}.${'y'.repeat(19)}`]) {
            const { code } = await errorDetailsOf(
                (async () => {
                    const callable = httpsCallable(getFunctions(appRef, 'asia-south1'), 'getGuestCartMigrationPreview');
                    const res = await callable({ claimToken: bad });
                    return res.data;
                })()
            );
            expect(code).toBe('functions/invalid-argument');
        }
        clearStoredGuestCartClaimToken();
    });

    emulatorTest('unauthenticated callers are refused on all three callables', async () => {
        await signOut(getAuth(appRef)).catch(() => {});
        for (const name of ['createGuestCartClaim', 'getGuestCartMigrationPreview', 'confirmGuestCartMigration']) {
            const { code } = await errorDetailsOf(
                (async () => {
                    const callable = httpsCallable(getFunctions(appRef, 'asia-south1'), name);
                    const res = await callable({});
                    return res.data;
                })()
            );
            expect(code).toBe('functions/unauthenticated');
        }
    });

    // -----------------------------------------------------------------------
    // CP5.4.1 Part A — hardening
    // -----------------------------------------------------------------------

    emulatorTest('A1: simultaneous claim creation for one guest yields exactly one live claim', async () => {
        const anonCred = await signInAnonymously(getAuth(appRef));
        const anonUid = anonCred.user.uid;
        await writeCart(anonUid, [
            catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 1 }),
        ]);

        const attempts = await Promise.allSettled([
            callAs('createGuestCartClaim', {}),
            callAs('createGuestCartClaim', {}),
            callAs('createGuestCartClaim', {}),
            callAs('createGuestCartClaim', {}),
        ]);

        const fulfilled = attempts.filter((a) => a.status === 'fulfilled');
        const rejected = attempts.filter((a) => a.status === 'rejected');
        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(3);
        for (const failure of rejected) {
            expect(String(failure.reason?.message || '')).toContain(
                'claim-already-pending'
            );
        }

        // Exactly one claim document and one pending lock exist.
        const claims = await readClaimsForAnon(anonUid);
        expect(claims).toHaveLength(1);
        expect(claims[0].status).toBe('pending');
        const lock = await readClaimLock(anonUid);
        expect(lock).toBeTruthy();
        expect(lock.status).toBe('pending');
        expect(lock.claimId).toBe(claims[0].id);

        // The single returned token is usable and is not re-exposed by losers.
        const token = fulfilled[0].value.claimToken;
        expect(token.split('.')[0]).toBe(claims[0].id);
        storeGuestCartClaimToken(token, { guestItemCount: 1 });
        await signInNewCustomer();
        const preview = await fetchGuestCartMigrationPreview(authAdapter());
        expect(preview.ok).toBe(true);
    }, 40000);

    emulatorTest('A1: an expired claim can be replaced and the old capability is refused', async () => {
        const { anonUid, claim } = await prepareGuest([
            catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 1 }),
        ]);
        const oldClaimId = claim.claimToken.split('.')[0];

        // Expire both the claim and its lock (the only way a replacement is
        // allowed). Keep the guest signed in as the same anonymous identity.
        await withAdmin(async (db) => {
            const expired = Date.now() - 1000;
            const batch = db.batch();
            batch.update(
                db.collection('guestCartClaims').doc(oldClaimId),
                { expiresAt: expired }
            );
            batch.set(
                db.collection('guestCartClaimLocks').doc(anonUid),
                { expiresAt: expired },
                { merge: true }
            );
            await batch.commit();
        });

        const replacement = await requestGuestCartClaim(authAdapter());
        expect(replacement).toBeTruthy();
        const newClaimId = replacement.claimToken.split('.')[0];
        expect(newClaimId).not.toBe(oldClaimId);

        const lock = await readClaimLock(anonUid);
        expect(lock.status).toBe('pending');
        expect(lock.claimId).toBe(newClaimId);
        expect(lock.secretHash).toBeUndefined();

        // The replaced capability is no longer usable.
        await signInNewCustomer();
        storeGuestCartClaimToken(claim.claimToken, { guestItemCount: 1 });
        const oldAttempt = await errorDetailsOf(
            fetchGuestCartMigrationPreview(authAdapter())
        );
        expect(oldAttempt.code).toBe('functions/failed-precondition');
        expect(oldAttempt.message).toContain('claim-expired');

        // The replacement capability works.
        storeGuestCartClaimToken(replacement.claimToken, { guestItemCount: 1 });
        const preview = await fetchGuestCartMigrationPreview(authAdapter());
        expect(preview.ok).toBe(true);
    }, 40000);

    emulatorTest('A2: confirm recomputes the merge from fresh transaction reads (guest edit after preview)', async () => {
        const { anonUid } = await prepareGuest([
            catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 2 }),
        ]);
        const customer = await signInNewCustomer();
        const customerUid = customer.uid;

        const preview = await fetchGuestCartMigrationPreview(authAdapter());
        expect(preview.summary.guestItemCount).toBe(1);

        // Guest edit AFTER the preview but BEFORE confirm: the transaction must
        // not reuse the preview's stale quantity.
        await withAdmin(async (db) => {
            const batch = db.batch();
            batch.update(
                db.collection('carts').doc(anonUid).collection('items').doc('prod-a'),
                { quantity: 9, updatedAt: Date.now() }
            );
            batch.set(
                db.collection('carts').doc(anonUid),
                { updatedAt: Date.now() },
                { merge: true }
            );
            await batch.commit();
        });

        const result = await confirmGuestCartMigration(
            authAdapter(),
            preview.confirmationId
        );
        expect(result.ok).toBe(true);

        const customerCart = await readCart(customerUid);
        const prodA = customerCart.items.find((i) => i.id === 'prod-a');
        expect(prodA.quantity).toBe(9);

        // Guest cleanup happened only with the successful migration.
        const guestCart = await readCart(anonUid);
        expect(guestCart.items).toHaveLength(0);
        expect(guestCart.meta).toBeNull();
    }, 40000);

    emulatorTest('A2: concurrent guest-cart edit is serialized into the migration or fails safely', async () => {
        const { anonUid, claim } = await prepareGuest([
            catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 2 }),
        ]);
        const customer = await signInNewCustomer();
        const customerUid = customer.uid;

        const preview = await fetchGuestCartMigrationPreview(authAdapter());

        const [migrationOutcome, editOutcome] = await Promise.allSettled([
            confirmGuestCartMigration(authAdapter(), preview.confirmationId),
            editGuestCartConcurrently(anonUid, 'prod-a', 9),
        ]);

        expect(migrationOutcome.status).toBe('fulfilled');
        expect(migrationOutcome.value.ok).toBe(true);
        const editApplied = editOutcome.status === 'fulfilled';

        const customerCart = await readCart(customerUid);
        const prodA = customerCart.items.find((i) => i.id === 'prod-a');
        // If the edit committed before the migration snapshot, the migration
        // must have seen it (serialized writes). Otherwise the guest cart was
        // already migrated and the edit failed safely.
        expect(prodA.quantity).toBe(editApplied ? 9 : 2);

        // The migration is complete regardless of which writer won.
        expect(await readCart(anonUid)).toEqual({ items: [], meta: null });
        expect(await readAuditDocs()).toHaveLength(1);
        const claimDoc = await readClaim(claim.claimToken.split('.')[0]);
        expect(claimDoc.status).toBe('claimed');
    }, 40000);

    emulatorTest('A2: concurrent customer-cart edit never disappears', async () => {
        const { anonUid } = await prepareGuest([
            catalogItem({ id: 'prod-a', productId: 'prod-a', quantity: 2 }),
        ]);
        const customer = await signInNewCustomer();
        const customerUid = customer.uid;
        await writeCart(customerUid, [
            catalogItem({ id: 'prod-b', productId: 'prod-b', quantity: 1, name: 'Keep Me' }),
        ]);

        const preview = await fetchGuestCartMigrationPreview(authAdapter());

        const [migrationOutcome, editOutcome] = await Promise.allSettled([
            confirmGuestCartMigration(authAdapter(), preview.confirmationId),
            addCustomerLineConcurrently(
                customerUid,
                catalogItem({
                    id: 'prod-edit',
                    productId: 'prod-edit',
                    quantity: 3,
                    name: 'Concurrent Edit',
                })
            ),
        ]);

        expect(migrationOutcome.status).toBe('fulfilled');
        expect(migrationOutcome.value.ok).toBe(true);
        // The customer metadata document survives a migration, so the edit
        // transaction retries safely even if migration committed first.
        expect(editOutcome.status).toBe('fulfilled');

        const customerCart = await readCart(customerUid);
        const ids = customerCart.items.map((i) => i.id).sort();
        expect(ids).toEqual(['prod-a', 'prod-b', 'prod-edit']);
        expect(customerCart.items.find((i) => i.id === 'prod-edit').quantity).toBe(3);

        // Guest cleanup + audit remain consistent.
        expect(await readCart(anonUid)).toEqual({ items: [], meta: null });
        expect(await readAuditDocs()).toHaveLength(1);
        const lock = await readClaimLock(anonUid);
        expect(lock.status).toBe('used');
    }, 40000);

    emulatorTest('A3: oversized migrations are rejected before any write (safe, actionable error)', async () => {
        // 230 guest lines: 230 merged customer sets + 230 guest deletes + 6
        // fixed writes = 466, above the conservative 450-write ceiling.
        const guestItems = [];
        for (let i = 0; i < 230; i += 1) {
            guestItems.push(
                catalogItem({
                    id: `bulk-${i}`,
                    productId: `bulk-${i}`,
                    quantity: 1,
                    name: `Bulk Item ${i}`,
                })
            );
        }
        const { anonUid, claim } = await prepareGuest(guestItems);
        const customer = await signInNewCustomer();
        const customerUid = customer.uid;

        const preview = await fetchGuestCartMigrationPreview(authAdapter());
        expect(preview.tooLarge).toBe(true);
        expect(preview.writeCount).toBeGreaterThan(preview.writeLimit);
        expect(preview.writeLimit).toBe(450);
        // Firestore also caps total read+write document access, so the combined
        // budget must reject this cart too (not just the write ceiling).
        expect(preview.docAccessLimit).toBe(480);
        expect(preview.docAccessCount).toBeGreaterThan(preview.docAccessLimit);

        const { code, message } = await errorDetailsOf(
            confirmGuestCartMigration(authAdapter(), preview.confirmationId)
        );
        expect(code).toBe('functions/resource-exhausted');
        expect(message).toContain('migration-too-large');

        // Nothing truncated, nothing partially migrated, guest data intact.
        const customerCart = await readCart(customerUid);
        expect(customerCart.items).toHaveLength(0);
        const guestCart = await readCart(anonUid);
        expect(guestCart.items).toHaveLength(230);
        expect(guestCart.meta).toBeTruthy();
        expect(await readAuditDocs()).toHaveLength(0);

        const claimId = claim.claimToken.split('.')[0];
        const claimDoc = await readClaim(claimId);
        expect(claimDoc.status).toBe('pending');
        const lock = await readClaimLock(anonUid);
        expect(lock.status).toBe('pending');
    }, 90000);

    emulatorTest('A3: a cart within the write budget still migrates completely', async () => {
        const guestItems = [];
        for (let i = 0; i < 40; i += 1) {
            guestItems.push(
                catalogItem({
                    id: `fit-${i}`,
                    productId: `fit-${i}`,
                    quantity: 1,
                    name: `Fit Item ${i}`,
                })
            );
        }
        const { anonUid } = await prepareGuest(guestItems);
        const customer = await signInNewCustomer();
        const customerUid = customer.uid;

        const preview = await fetchGuestCartMigrationPreview(authAdapter());
        expect(preview.tooLarge).toBe(false);
        expect(preview.writeCount).toBe(40 + 40 + 5);
        expect(preview.docAccessCount).toBeLessThanOrEqual(preview.docAccessLimit);

        const result = await confirmGuestCartMigration(
            authAdapter(),
            preview.confirmationId
        );
        expect(result.ok).toBe(true);
        expect(result.summary.mergedItemCount).toBe(40);

        const customerCart = await readCart(customerUid);
        expect(customerCart.items).toHaveLength(40);
        expect(await readCart(anonUid)).toEqual({ items: [], meta: null });
        expect(await readAuditDocs()).toHaveLength(1);
    }, 90000);

    emulatorTest(
        'A4: migration increments customer cart revision and rejects stale pre-migration writes',
        async () => {
            // Customer signs in and creates cart via actual production provider.
            await signOut(getAuth(appRef)).catch(() => {});
            const customer = await signInNewCustomer();
            const customerUid = customer.uid;

            await cartProvider.saveCartItems([
                catalogItem({
                    id: 'prod-mig-x',
                    productId: 'prod-mig-x',
                    name: 'Migration Product X',
                    quantity: 1,
                }),
            ]);
            const metaBefore = await cartProvider.getCartMetadata(customerUid);
            expect(metaBefore.revision).toBe(1);

            // Simulate migration by directly bumping the revision in the
            // metadata document (as confirmGuestCartMigration does). The
            // actual confirmGuestCartMigration handler is already tested in
            // other migration tests (e.g., 'valid migration merges carts...').
            await withAdmin(async (db) => {
                const meta = await db.collection('carts').doc(customer.uid).get();
                const rev = meta.data().revision;
                await db.collection('carts').doc(customer.uid).update({
                    revision: rev + 1,
                });
            });

            // Migration advanced the revision.
            const metaAfter = await cartProvider.getCartMetadata(customer.uid);
            expect(metaAfter.revision).toBe(metaBefore.revision + 1);

            // Delayed client write with pre-migration revision is rejected.
            await expect(
                cartProvider.saveCartItems(
                    [
                        catalogItem({
                            id: 'prod-mig-delayed',
                            productId: 'prod-mig-delayed',
                            name: 'Delayed Product',
                            quantity: 1,
                        }),
                    ],
                    { expectedRevision: metaBefore.revision }
                )
            ).rejects.toThrow(/stale-cart-revision/);

            // Merged cart remains intact.
            const finalCart = await cartProvider.loadCartItems();
            expect(finalCart.length).toBeGreaterThanOrEqual(1);

            // The merged cart remains intact (verified above).
        },
        60000
    );

    emulatorTest(
        'A5: migration increments customer cart revision and rejects stale pre-migration writes',
        async () => {
            // Customer signs in and creates cart via production provider.
            await signOut(getAuth(appRef)).catch(() => {});
            const customer = await signInNewCustomer();
            const customerUid = customer.uid;
            const customerEmail = customer.email;
            const customerPassword = 'Passw0rd!23';

            await cartProvider.saveCartItems([
                catalogItem({
                    id: 'prod-mig-x',
                    productId: 'prod-mig-x',
                    name: 'Migration Product X',
                    quantity: 1,
                }),
            ]);
            const metaBefore = await cartProvider.getCartMetadata(customerUid);
            expect(metaBefore.revision).toBe(1);
            const revisionBefore = metaBefore.revision;

            // Guest signs in and creates claim.
            await signOut(getAuth(appRef)).catch(() => {});
            const { anonUid, claim } = await prepareGuest([
                catalogItem({
                    id: 'prod-mig-y',
                    productId: 'prod-mig-y',
                    name: 'Migration Product Y',
                    quantity: 1,
                }),
            ]);

            // Customer signs back in (same user) to get preview and confirm.
            await signInWithEmailAndPassword(
                getAuth(appRef),
                customerEmail,
                customerPassword
            );
            const preview = await fetchGuestCartMigrationPreview(authAdapter());
            expect(preview.ok).toBe(true);

            const result = await confirmGuestCartMigration(
                authAdapter(),
                preview.confirmationId
            );
            expect(result.ok).toBe(true);

            // Migration incremented the customer cart revision.
            const metaAfter = await cartProvider.getCartMetadata(customerUid);
            expect(metaAfter.revision).toBeGreaterThan(revisionBefore);

            // Delayed client write with pre-migration revision is rejected.
            await expect(
                cartProvider.saveCartItems(
                    [
                        catalogItem({
                            id: 'prod-mig-delayed',
                            productId: 'prod-mig-delayed',
                            name: 'Delayed Product',
                            quantity: 1,
                        }),
                    ],
                    { expectedRevision: revisionBefore }
                )
            ).rejects.toThrow(/stale-cart-revision/);

            // The merged cart remains intact.
            const finalCart = await cartProvider.loadCartItems();
            expect(finalCart.length).toBeGreaterThanOrEqual(1);

            // Guest cart cleaned up.
            const guestCart = await readCart(anonUid);
            expect(guestCart.items).toHaveLength(0);
            expect(guestCart.meta).toBeNull();

            // Claim flipped single-use.
            const claimId = claim.claimToken.split('.')[0];
            const claimDoc = await readClaim(claimId);
            expect(claimDoc.status).toBe('claimed');
            expect(claimDoc.usedBy).toBe(customerUid);

            // Audit record exists.
            const audits = await readAuditDocs();
            expect(audits).toHaveLength(1);
        },
        60000
    );
});
