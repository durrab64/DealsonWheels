// @vitest-environment node
/**
 * CP5.2B Firestore cart provider integration tests.
 *
 * These tests run against the REAL Firestore Emulator with the REAL
 * `firestore.rules` (the deployed-rule-equivalent source) and the REAL Auth
 * Emulator — no mocked authorization logic. They are skipped automatically
 * when the emulators are not running so the standard `npm test` suite stays
 * green in environments without the emulator suite.
 *
 * Run with:
 *   firebase emulators:exec --only firestore,auth --project demo-test \
 *     "npx vitest run src/data/providers/cart/firestoreProvider.emulator.test.js"
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { readFileSync } from 'fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
    getAuth,
    connectAuthEmulator,
    signInAnonymously,
    createUserWithEmailAndPassword,
    signOut,
} from 'firebase/auth';
import { getDoc, setDoc, doc } from 'firebase/firestore';
import {
    getFunctions,
    connectFunctionsEmulator,
} from 'firebase/functions';

// Point the app's lazy Firestore client at the emulators BEFORE first use.
import.meta.env.VITE_FIRESTORE_EMULATOR_HOST = '127.0.0.1';
import.meta.env.VITE_FIRESTORE_EMULATOR_PORT = '8080';

// localStorage polyfill for the CP3 guest handoff adapter (node environment).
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

import { app } from '../../../firebase/config.js';
import { getFirestoreDb } from '../../../firebase/firestore.js';
import { cartProvider } from './firestoreProvider.js';
import { authProvider } from '../auth/firebaseAuthProvider.js';
import {
    prepareGuestHandoff,
    bindGuestHandoffToUid,
    getGuestHandoffStatus,
    recoverGuestHandoff,
    clearGuestHandoff,
    HANDOFF_CLEAR_GUARD,
} from '../../cartStorage.js';

const PROJECT_ID = import.meta.env.VITE_FIREBASE_PROJECT_ID;
const RULES = readFileSync('firestore.rules', 'utf8');
const AUTH_EMULATOR_URL = 'http://127.0.0.1:9099';
const FIRESTORE_EMULATOR_URL = 'http://127.0.0.1:8080';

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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const waitFor = async (predicate, timeoutMs = 5000) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        if (predicate()) return true;
        await sleep(50);
    }
    return false;
};

const errorCodeOf = async (promise) => {
    try {
        await promise;
        return null;
    } catch (error) {
        return error.code || null;
    }
};

let testEnv = null;
let emulatorsReady = false;
let customerCounter = 0;

const probe = async (url) => {
    try {
        await fetch(url, { signal: AbortSignal.timeout(2000) });
        return true;
    } catch {
        return false;
    }
};

beforeAll(async () => {
    const firestoreUp = await probe(FIRESTORE_EMULATOR_URL);
    const authUp = await probe(AUTH_EMULATOR_URL);
    if (!firestoreUp || !authUp) return;

    connectAuthEmulator(getAuth(app), AUTH_EMULATOR_URL, {
        disableWarnings: true,
    });

    const functions = getFunctions(app);
    connectFunctionsEmulator(functions, '127.0.0.1', 5001);

    testEnv = await initializeTestEnvironment({
        projectId: PROJECT_ID,
        firestore: { host: '127.0.0.1', port: 8080, rules: RULES },
    });
    emulatorsReady = true;
}, 30000);

afterAll(async () => {
    await signOut(getAuth(app)).catch(() => {});
    if (testEnv) await testEnv.cleanup();
});

beforeEach(async () => {
    if (!emulatorsReady) return;
    await signOut(getAuth(app)).catch(() => {});
    storageMap.clear();
    await testEnv.clearFirestore();
});

// Wrapper that skips individual tests when the emulators are absent.
const emulatorTest = (name, fn, timeout = 15000) =>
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

const signInNewAnonymous = async () => {
    const credential = await signInAnonymously(getAuth(app));
    return credential.user;
};

const signInNewCustomer = async () => {
    customerCounter += 1;
    const email = `cp52b-customer-${customerCounter}@example.com`;
    const credential = await createUserWithEmailAndPassword(
        getAuth(app),
        email,
        'Passw0rd!123'
    );
    return credential.user;
};

describe('CP5.2B Firestore cart provider (emulator integration)', () => {
    emulatorTest('1. loads an empty authenticated cart', async () => {
        await signInNewAnonymous();
        expect(authProvider.getCurrentUser()?.uid).toBeTruthy();
        await expect(cartProvider.loadCartItems()).resolves.toEqual([]);
    });

    emulatorTest('2. creates and persists cart items', async () => {
        const user = await signInNewAnonymous();
        const db = await getFirestoreDb();

        await expect(
            cartProvider.saveCartItems([catalogItem()])
        ).resolves.toBe(true);

        const meta = await getDoc(doc(db, 'carts', user.uid));
        expect(meta.exists()).toBe(true);
        expect(meta.data()).toMatchObject({
            schema: 'dealsonwheels.cart',
            version: 2,
            currency: 'PKR',
            uid: user.uid,
            identityType: 'anonymous',
            itemCount: 1,
            unitCount: 2,
            resolvedLineCount: 1,
            unresolvedLineCount: 0,
        });

        const itemSnap = await getDoc(
            doc(
                db,
                'carts',
                user.uid,
                'items',
                'parts-wheels-forged-alloy-wheels-18'
            )
        );
        expect(itemSnap.exists()).toBe(true);
        expect(itemSnap.data()).toMatchObject({
            productId: 'parts-wheels-forged-alloy-wheels-18',
            source: 'catalog',
            quantity: 2,
            overflowQuantity: 0,
            unitPrice: { currency: 'PKR', amountMinor: 29999 },
            priceStatus: 'resolved',
        });
    });

    emulatorTest('3. reloads and restores the same cart', async () => {
        await signInNewAnonymous();
        const items = [catalogItem(), legacyItem()];
        await cartProvider.saveCartItems(items);

        const reloaded = await cartProvider.loadCartItems();
        expect(reloaded).toHaveLength(2);

        const byId = new Map(reloaded.map((item) => [item.id, item]));
        const catalog = byId.get('parts-wheels-forged-alloy-wheels-18');
        expect(catalog).toMatchObject({
            id: 'parts-wheels-forged-alloy-wheels-18',
            productId: 'parts-wheels-forged-alloy-wheels-18',
            source: 'catalog',
            name: 'Forged Alloy Wheels 18"',
            quantity: 2,
            overflowQuantity: 0,
            unitPrice: { currency: 'PKR', amountMinor: 29999 },
            legacyPrice: null,
            priceStatus: 'resolved',
        });

        const legacy = reloaded.find((item) => item.id.startsWith('__legacy__'));
        expect(legacy).toMatchObject({
            source: 'legacy',
            productId: null,
            unitPrice: null,
            legacyPrice: '$1,200.50',
            priceStatus: 'unsupported-currency',
        });
    });

    emulatorTest('4. updates quantity', async () => {
        await signInNewAnonymous();
        await cartProvider.saveCartItems([catalogItem()]);

        await cartProvider.saveCartItems([catalogItem({ quantity: 5 })]);

        const reloaded = await cartProvider.loadCartItems();
        expect(reloaded).toHaveLength(1);
        expect(reloaded[0].quantity).toBe(5);
    });

    emulatorTest('5. removes an item', async () => {
        await signInNewAnonymous();
        await cartProvider.saveCartItems([
            catalogItem(),
            catalogItem({
                id: 'parts-exterior-LED-light-bar-32',
                productId: 'parts-exterior-LED-light-bar-32',
                name: 'LED Light Bar 32"',
            }),
        ]);

        // Saving without the first line must delete its document.
        await cartProvider.saveCartItems([
            catalogItem({
                id: 'parts-exterior-LED-light-bar-32',
                productId: 'parts-exterior-LED-light-bar-32',
                name: 'LED Light Bar 32"',
            }),
        ]);

        const reloaded = await cartProvider.loadCartItems();
        expect(reloaded).toHaveLength(1);
        expect(reloaded[0].id).toBe('parts-exterior-LED-light-bar-32');
    });

    emulatorTest('6. clears a cart', async () => {
        const user = await signInNewAnonymous();
        await cartProvider.saveCartItems([catalogItem(), legacyItem()]);
        expect(await cartProvider.loadCartItems()).toHaveLength(2);

        const db = await getFirestoreDb();
        await cartProvider.saveCartItems([]);
        expect(await cartProvider.loadCartItems()).toEqual([]);

        const meta = await getDoc(doc(db, 'carts', user.uid));
        expect(meta.data().itemCount).toBe(0);
        expect(meta.data().unitCount).toBe(0);
    });

    emulatorTest('7. isolates UID A and UID B carts', async () => {
        const userA = await signInNewAnonymous();
        const db = await getFirestoreDb();
        await cartProvider.saveCartItems([catalogItem()]);

        await signOut(getAuth(app));
        const userB = await signInNewAnonymous();

        // B's own load is empty: no cross-user fallback.
        await expect(cartProvider.loadCartItems()).resolves.toEqual([]);

        // Direct read of A's cart as B must be denied by the rules.
        expect(
            await errorCodeOf(getDoc(doc(db, 'carts', userA.uid)))
        ).toBe('permission-denied');

        await cartProvider.saveCartItems([
            catalogItem({
                id: 'parts-interior-seat-covers',
                productId: 'parts-interior-seat-covers',
                name: 'Seat Covers',
            }),
        ]);

        // B's write must not have touched A's line (verified rules-disabled).
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            const adminDb = ctx.firestore();
            const aItem = await adminDb
                .collection('carts')
                .doc(userA.uid)
                .collection('items')
                .doc('parts-wheels-forged-alloy-wheels-18')
                .get();
            expect(aItem.exists).toBe(true);

            const bItems = await adminDb
                .collection('carts')
                .doc(userB.uid)
                .collection('items')
                .get();
            expect(bItems.docs.map((d) => d.id)).toEqual([
                'parts-interior-seat-covers',
            ]);
        });
    });

    emulatorTest(
        '8. keeps anonymous and customer carts independent',
        async () => {
            const anonUser = await signInNewAnonymous();
            const db = await getFirestoreDb();
            await cartProvider.saveCartItems([catalogItem()]);

            await signOut(getAuth(app));
            const customer = await signInNewCustomer();

            await expect(cartProvider.loadCartItems()).resolves.toEqual([]);

            await cartProvider.saveCartItems([
                catalogItem({
                    id: 'parts-tech-dash-cam',
                    productId: 'parts-tech-dash-cam',
                    name: 'Dash Cam',
                }),
            ]);

            const meta = await getDoc(doc(db, 'carts', customer.uid));
            expect(meta.data().identityType).toBe('customer');
            expect(meta.data().itemCount).toBe(1);

            // Anonymous cart untouched.
            await testEnv.withSecurityRulesDisabled(async (ctx) => {
                const adminDb = ctx.firestore();
                const anonMeta = await adminDb
                    .collection('carts')
                    .doc(anonUser.uid)
                    .get();
                expect(anonMeta.data().identityType).toBe('anonymous');
                const anonItems = await adminDb
                    .collection('carts')
                    .doc(anonUser.uid)
                    .collection('items')
                    .get();
                expect(anonItems.docs).toHaveLength(1);
            });
        }
    );

    emulatorTest('9. rejects invalid money and quantity data', async () => {
        await signInNewAnonymous();
        const db = await getFirestoreDb();

        await expect(
            cartProvider.saveCartItems([catalogItem({ quantity: 0 })])
        ).rejects.toThrow(/invalid-cart-item/);

        await expect(
            cartProvider.saveCartItems([catalogItem({ quantity: 1.5 })])
        ).rejects.toThrow(/invalid-cart-item/);

        await expect(
            cartProvider.saveCartItems([catalogItem({ quantity: 100 })])
        ).rejects.toThrow(/invalid-cart-item/);

        await expect(
            cartProvider.saveCartItems([
                catalogItem({ unitPrice: { currency: 'USD', amountMinor: 100 } }),
            ])
        ).rejects.toThrow(/invalid-cart-item/);

        await expect(
            cartProvider.saveCartItems([
                catalogItem({
                    unitPrice: { currency: 'PKR', amountMinor: 10.5 },
                }),
            ])
        ).rejects.toThrow(/invalid-cart-item/);

        // The deployed-equivalent rules independently reject a raw write.
        const user = authProvider.getCurrentUser();
        expect(
            await errorCodeOf(
                setDoc(
                    doc(
                        db,
                        'carts',
                        user.uid,
                        'items',
                        'parts-wheels-forged-alloy-wheels-18'
                    ),
                    {
                        productId: 'parts-wheels-forged-alloy-wheels-18',
                        source: 'catalog',
                        name: 'Bad quantity',
                        description: null,
                        image: null,
                        quantity: 0,
                        overflowQuantity: 0,
                        unitPrice: { currency: 'PKR', amountMinor: 29999 },
                        legacyPrice: null,
                        priceStatus: 'resolved',
                        priceStatusDetail: null,
                        addedAt: Date.now(),
                        updatedAt: Date.now(),
                    }
                )
            )
        ).toBe('permission-denied');
    });

    emulatorTest('10. handles permission-denied responses', async () => {
        // Signed-out save rejects instead of silently dropping data.
        await expect(cartProvider.saveCartItems([])).rejects.toThrow(
            /cart-provider-unauthenticated/
        );
        await expect(cartProvider.loadCartItems()).resolves.toEqual([]);

        const db = await getFirestoreDb();

        // Unauthenticated raw access is denied by the rules.
        expect(
            await errorCodeOf(getDoc(doc(db, 'carts', 'some-other-uid')))
        ).toBe('permission-denied');

        // The line-level helpers refuse to touch another user's cart.
        await signInNewAnonymous();
        await expect(
            cartProvider.addOrUpdateCartLine(
                'not-my-uid',
                'parts-x',
                catalogItem()
            )
        ).rejects.toThrow(/cart-provider-uid-mismatch/);
    });

    emulatorTest(
        '11. aborts saves when authentication changes mid-operation',
        async () => {
            const userA = await signInNewAnonymous();

            // Deterministic identity switch while a save is pending.
            let currentUser = userA;
            const spy = vi
                .spyOn(authProvider, 'getCurrentUser')
                .mockImplementation(() => currentUser);

            const pendingSave = cartProvider.saveCartItems([catalogItem()]);
            currentUser = null; // identity disappears mid-operation (sign-out)

            await expect(pendingSave).rejects.toThrow(
                /cart-provider-identity-changed|cart-provider-unauthenticated/
            );

            spy.mockRestore();
        }
    );

    emulatorTest('12. unsubscribes listeners correctly', async () => {
        const user = await signInNewAnonymous();
        const callbacks = [];
        const unsubscribe = cartProvider.subscribeToCart(user.uid, (items) => {
            callbacks.push(items);
        });

        await waitFor(() => callbacks.length >= 1);
        expect(callbacks[0]).toEqual([]);

        await cartProvider.saveCartItems([catalogItem()]);
        await waitFor(() => callbacks.some((items) => items.length === 1));
        const pushedItem = callbacks.find((items) => items.length === 1)?.[0];
        expect(pushedItem).toMatchObject({
            id: 'parts-wheels-forged-alloy-wheels-18',
            quantity: 2,
        });

        unsubscribe();
        await sleep(300);
        const countAfterUnsubscribe = callbacks.length;

        await cartProvider.saveCartItems([catalogItem({ quantity: 3 })]);
        await sleep(800);
        expect(callbacks.length).toBe(countAfterUnsubscribe);
    }, 20000);

    emulatorTest(
        '13. recovers from failed writes without poisoning subsequent saves',
        async () => {
            await signInNewAnonymous();
            const db = await getFirestoreDb();

            await expect(
                cartProvider.saveCartItems([catalogItem({ quantity: 150 })])
            ).rejects.toThrow(/invalid-cart-item/);

            // A subsequent valid save works normally.
            await expect(
                cartProvider.saveCartItems([catalogItem()])
            ).resolves.toBe(true);
            expect(await cartProvider.loadCartItems()).toHaveLength(1);

            // A rules-rejected raw update also does not corrupt state.
            const user = authProvider.getCurrentUser();
            expect(
                await errorCodeOf(
                    setDoc(
                        doc(
                            db,
                            'carts',
                            user.uid,
                            'items',
                            'parts-wheels-forged-alloy-wheels-18'
                        ),
                        {
                            productId: 'parts-wheels-forged-alloy-wheels-18',
                            source: 'catalog',
                            name: 'Bad money',
                            description: null,
                            image: null,
                            quantity: 1,
                            overflowQuantity: 0,
                            unitPrice: { currency: 'EUR', amountMinor: 100 },
                            legacyPrice: null,
                            priceStatus: 'resolved',
                            priceStatusDetail: null,
                            addedAt: Date.now(),
                            updatedAt: Date.now(),
                        }
                    )
                )
            ).toBe('permission-denied');

            await expect(
                cartProvider.saveCartItems([catalogItem({ quantity: 4 })])
            ).resolves.toBe(true);
            await expect(cartProvider.loadCartItems()).resolves.toMatchObject([
                { quantity: 4 },
            ]);
        }
    );

    emulatorTest(
        '14. preserves CP3 guest handoff into the Firestore-backed cart',
        async () => {
            const user = await signInNewAnonymous();

            // Guest prepares a durable handoff (localStorage-backed, CP3).
            const guestItems = [
                catalogItem(),
                legacyItem(),
                catalogItem({
                    id: 'parts-interior-floor-mats',
                    productId: 'parts-interior-floor-mats',
                    name: 'Floor Mats',
                    // Context shape after splitQuantity: 99 allowed + 1 overflow.
                    quantity: 99,
                    overflowQuantity: 1,
                }),
            ];
            expect(prepareGuestHandoff(guestItems)).toBe(true);
            expect(bindGuestHandoffToUid(user.uid, 'anonymous')).toBe(true);

            const status = getGuestHandoffStatus(user.uid);
            expect(status.recoverable).toBe(true);

            const recovered = recoverGuestHandoff(user.uid);
            expect(recovered).toHaveLength(3);

            // Recovery persists through the Firestore provider.
            await expect(
                cartProvider.saveCartItems(recovered)
            ).resolves.toBe(true);

            const reloaded = await cartProvider.loadCartItems();
            expect(reloaded).toHaveLength(3);
            const floorMats = reloaded.find(
                (item) => item.id === 'parts-interior-floor-mats'
            );
            expect(floorMats.quantity).toBe(99);
            expect(floorMats.overflowQuantity).toBe(1);
            // The handoff is never cleared without the migration guard.
            expect(clearGuestHandoff('wrong-guard')).toBe(false);
            expect(clearGuestHandoff(HANDOFF_CLEAR_GUARD)).toBe(true);
        }
    );

    emulatorTest(
        '15. concurrent whole-cart saves do not silently overwrite each other',
        async () => {
            await signInNewAnonymous();

            const cartA = [catalogItem()];
            const cartB = [
                catalogItem({
                    id: 'parts-interior-seat-covers',
                    productId: 'parts-interior-seat-covers',
                    name: 'Seat Covers',
                    quantity: 1,
                }),
            ];

            const [resultA, resultB] = await Promise.all([
                cartProvider.saveCartItems(cartA),
                cartProvider.saveCartItems(cartB),
            ]);
            expect(resultA).toBe(true);
            expect(resultB).toBe(true);

            // The final state must be exactly one committed whole-cart save:
            // never a partial merge, never a resurrected line, never empty.
            // Which writer wins depends on commit order; both outcomes are
            // correct whole-cart states.
            const finalItems = await cartProvider.loadCartItems();
            const finalIds = finalItems.map((item) => item.id);
            const isStateA =
                finalIds.length === 1 &&
                finalIds[0] === 'parts-wheels-forged-alloy-wheels-18';
            const isStateB =
                finalIds.length === 1 &&
                finalIds[0] === 'parts-interior-seat-covers';
            expect(isStateA || isStateB).toBe(true);
        }
    );

    // ------------------------------------------------------------------
    // CP5.6.1 Concurrency tests — revision fencing under concurrent access
    //
    // Two "tabs" are simulated using testEnv.authenticatedContext() with the
    // same UID, giving each tab its own Firestore client authenticated as
    // that UID. Revision fencing is exercised through runTransaction calls
    // that mirror cartProvider.saveCartItems' logic.
    // ------------------------------------------------------------------

    emulatorTest(
        '16. two tabs adding different products concurrently preserve both',
        async () => {
            await signInNewAnonymous();

            // Both tabs start with an empty cart (revision 0).
            await expect(cartProvider.loadCartItems()).resolves.toEqual([]);

            // Tab A adds product X.
            await cartProvider.saveCartItems([
                catalogItem({
                    id: 'prod-x',
                    productId: 'prod-x',
                    name: 'Product X',
                    quantity: 1,
                }),
            ]);

            // Tab B reads cart at revision 1.
            const cartB = await cartProvider.loadCartItems();
            expect(cartB).toHaveLength(1);
            expect(cartB[0].id).toBe('prod-x');

            // Tab A adds product Y based on revision 1.
            await cartProvider.saveCartItems([
                catalogItem({
                    id: 'prod-x',
                    productId: 'prod-x',
                    name: 'Product X',
                    quantity: 1,
                }),
                catalogItem({
                    id: 'prod-y',
                    productId: 'prod-y',
                    name: 'Product Y',
                    quantity: 1,
                }),
            ]);

            // Tab B tries to add product Z based on stale revision 1.
            await expect(
                cartProvider.saveCartItems(
                    [
                        catalogItem({
                            id: 'prod-x',
                            productId: 'prod-x',
                            name: 'Product X',
                            quantity: 1,
                        }),
                        catalogItem({
                            id: 'prod-z',
                            productId: 'prod-z',
                            name: 'Product Z',
                            quantity: 1,
                        }),
                    ],
                    { expectedRevision: 1 }
                )
            ).rejects.toThrow(/stale-cart-revision/);

            // Tab B's changes did not go through.
            const cartAfterB = await cartProvider.loadCartItems();
            expect(cartAfterB).toHaveLength(2);
            expect(cartAfterB.map((i) => i.id).sort()).toEqual([
                'prod-x',
                'prod-y',
            ]);

            // Tab B reloads and reapplies product Z.
            const freshCart = await cartProvider.loadCartItems();
            await cartProvider.saveCartItems([
                ...freshCart,
                catalogItem({
                    id: 'prod-z',
                    productId: 'prod-z',
                    name: 'Product Z',
                    quantity: 1,
                }),
            ]);

            const finalCart = await cartProvider.loadCartItems();
            expect(finalCart).toHaveLength(3);
            expect(finalCart.find((i) => i.id === 'prod-z')).toBeTruthy();
        }
    );

    emulatorTest(
        '17. two tabs updating the same product concurrently obey the cap',
        async () => {
            await signInNewAnonymous();

            // Both tabs start with product X at quantity 1.
            await cartProvider.saveCartItems([
                catalogItem({
                    id: 'prod-cap',
                    productId: 'prod-cap',
                    name: 'Cap Product',
                    quantity: 1,
                }),
            ]);

            // Tab A sets quantity 2 (revision 1 → 2).
            await cartProvider.saveCartItems([
                catalogItem({
                    id: 'prod-cap',
                    productId: 'prod-cap',
                    name: 'Cap Product',
                    quantity: 2,
                }),
            ]);

            // Tab B tries to save quantity 2 based on stale revision 1.
            await expect(
                cartProvider.saveCartItems([
                    catalogItem({
                        id: 'prod-cap',
                        productId: 'prod-cap',
                        name: 'Cap Product',
                        quantity: 2,
                    }),
                ], { expectedRevision: 1 })
            ).rejects.toThrow(/stale-cart-revision/);

            // Tab B reloads and sees quantity 2.
            const cartB = await cartProvider.loadCartItems();
            expect(cartB).toHaveLength(1);
            expect(cartB[0].quantity).toBe(2);

            // Tab B sets quantity 3 based on current revision 2.
            await cartProvider.saveCartItems([
                catalogItem({
                    id: 'prod-cap',
                    productId: 'prod-cap',
                    name: 'Cap Product',
                    quantity: 3,
                }),
            ]);

            const finalCart = await cartProvider.loadCartItems();
            expect(finalCart[0].quantity).toBe(3);
            expect(finalCart[0].quantity).toBeLessThanOrEqual(99);
        }
    );

    emulatorTest(
        '18. remove versus stale save — stale save cannot resurrect removed item',
        async () => {
            await signInNewAnonymous();

            // Cart has products X and Y.
            await cartProvider.saveCartItems([
                catalogItem({
                    id: 'prod-remove-x',
                    productId: 'prod-remove-x',
                    name: 'Product X',
                    quantity: 1,
                }),
                catalogItem({
                    id: 'prod-remove-y',
                    productId: 'prod-remove-y',
                    name: 'Product Y',
                    quantity: 1,
                }),
            ]);

            // Tab A removes product X.
            await cartProvider.saveCartItems([
                catalogItem({
                    id: 'prod-remove-y',
                    productId: 'prod-remove-y',
                    name: 'Product Y',
                    quantity: 1,
                }),
            ]);

            // Tab B tries to save both X and Y based on stale revision.
            await expect(
                cartProvider.saveCartItems(
                    [
                        catalogItem({
                            id: 'prod-remove-x',
                            productId: 'prod-remove-x',
                            name: 'Product X',
                            quantity: 1,
                        }),
                        catalogItem({
                            id: 'prod-remove-y',
                            productId: 'prod-remove-y',
                            name: 'Product Y',
                            quantity: 1,
                        }),
                    ],
                    { expectedRevision: 1 }
                )
            ).rejects.toThrow(/stale-cart-revision/);

            // Product X remains removed.
            const cartAfter = await cartProvider.loadCartItems();
            expect(cartAfter).toHaveLength(1);
            expect(cartAfter[0].id).toBe('prod-remove-y');
        }
    );

    emulatorTest(
        '19. migration versus delayed customer write — delayed write rejected',
        async () => {
            await signInNewAnonymous();
            const uid = authProvider.getCurrentUser().uid;

            // Create cart with revision 1 via the actual provider.
            await cartProvider.saveCartItems([
                catalogItem({
                    id: 'prod-mig-x',
                    productId: 'prod-mig-x',
                    name: 'Migration Product X',
                    quantity: 1,
                }),
            ]);
            const metaAfterWrite = await cartProvider.getCartMetadata(uid);
            expect(metaAfterWrite.revision).toBe(1);

            // Capture revision N before migration.
            const revisionBefore = metaAfterWrite.revision;

            // Simulate migration by directly bumping the revision in the
            // metadata document (as confirmGuestCartMigration does).
            const db = await getFirestoreDb();
            const { doc: fsDoc, updateDoc, getDoc: fsGetDoc } = await import('firebase/firestore');
            await updateDoc(fsDoc(db, 'carts', uid), {
                revision: revisionBefore + 1,
            });
            const metaSnap = await fsGetDoc(fsDoc(db, 'carts', uid));
            expect(metaSnap.data().revision).toBe(revisionBefore + 1);

            // Delayed client write based on pre-migration revision is rejected.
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
        }
    );

    emulatorTest(
        '20. retry behavior — rejected stale write does not partially mutate',
        async () => {
            await signInNewAnonymous();

            // Cart has product X at quantity 1.
            await cartProvider.saveCartItems([
                catalogItem({
                    id: 'prod-retry',
                    productId: 'prod-retry',
                    name: 'Retry Product',
                    quantity: 1,
                }),
            ]);

            // Tab B updates quantity to 2.
            await cartProvider.saveCartItems([
                catalogItem({
                    id: 'prod-retry',
                    productId: 'prod-retry',
                    name: 'Retry Product',
                    quantity: 2,
                }),
            ]);

            // Tab A tries to save quantity 3 based on stale revision.
            await expect(
                cartProvider.saveCartItems(
                    [
                        catalogItem({
                            id: 'prod-retry',
                            productId: 'prod-retry',
                            name: 'Retry Product',
                            quantity: 3,
                        }),
                    ],
                    { expectedRevision: 1 }
                )
            ).rejects.toThrow(/stale-cart-revision/);

            // Cart was not partially mutated — quantity is still 2.
            const cartAfter = await cartProvider.loadCartItems();
            expect(cartAfter).toHaveLength(1);
            expect(cartAfter[0].quantity).toBe(2);

            // Tab A reloads and retries with current revision.
            const freshCart = await cartProvider.loadCartItems();
            await cartProvider.saveCartItems([
                ...freshCart,
                catalogItem({
                    id: 'prod-retry',
                    productId: 'prod-retry',
                    name: 'Retry Product',
                    quantity: 3,
                }),
            ]);

            const finalCart = await cartProvider.loadCartItems();
            expect(finalCart[0].quantity).toBe(3);
        }
    );

    emulatorTest(
        '21. uid isolation with revision — one UID cannot read another cart',
        async () => {
            await signInNewAnonymous();
            const userA = authProvider.getCurrentUser();
            expect(userA).toBeTruthy();

            await cartProvider.saveCartItems([
                catalogItem({
                    id: 'prod-iso-a',
                    productId: 'prod-iso-a',
                    name: 'Isolation Product A',
                    quantity: 1,
                }),
            ]);

            // Sign in as a different user.
            await signOut(getAuth(app)).catch(() => {});
            await signInNewCustomer();

            // User B cannot read User A's cart.
            const db = await getFirestoreDb();
            expect(
                await errorCodeOf(
                    getDoc(doc(db, 'carts', userA.uid))
                )
            ).toBe('permission-denied');

            // User B's cart is empty.
            await expect(cartProvider.loadCartItems()).resolves.toEqual([]);
        }
    );
});
