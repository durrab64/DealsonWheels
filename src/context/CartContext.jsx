import React, {
    createContext,
    useContext,
    useState,
    useEffect,
    useRef,
    useCallback,
    useMemo,
} from 'react';
import {
    loadCartItems,
    saveCartItems,
    getCartMetadata,
    prepareGuestHandoff,
    bindGuestHandoffToUid,
    getGuestHandoffStatus,
    recoverGuestHandoff,
    HANDOFF_IDENTITY,
    HANDOFF_STATUS,
} from '../data/cartStorage';
import { authProvider, cartProvider } from '../data/compose.js';
import { maybeCreateGuestCartClaim } from '../data/guestCartClaim.js';
import {
    createMoney,
    addMoney,
    multiplyMoney,
    isValidMoney,
    parsePKRDisplay,
} from '../data/money';
import {
    MAX_QUANTITY_PER_ITEM,
    splitQuantity,
} from '../data/cartLimits';

const CartContext = createContext();

export const useCart = () => {
    const context = useContext(CartContext);
    if (!context) {
        throw new Error('useCart must be used within a CartProvider');
    }
    return context;
};

/**
 * Resolve the current guest identity from Firebase, falling back to the
 * transitional persisted profile only while Firebase has not initialized.
 *
 * A signed-in (non-anonymous) customer is never treated as a guest.
 */
const resolveIdentity = () => {
    const current = authProvider.getCurrentUser();
    if (current) {
        return {
            isGuest: Boolean(current.isAnonymous),
            uid: current.uid || null,
        };
    }

    const persisted = authProvider.loadUser();
    if (persisted && persisted.isAnonymous !== true) {
        return { isGuest: false, uid: persisted.id ? String(persisted.id) : null };
    }

    return { isGuest: true, uid: null };
};

export const CartProvider = ({ children }) => {
    // Persistence (validation, parsing, serialization) lives in the adapter.
    // Cart loading is now asynchronous; start empty and hydrate once the UID
    // is known. Do not seed state from a synchronous loadCartItems() call.
    const [cartItems, setCartItems] = useState([]);

    // Hydration and error state for asynchronous cart loading.
    const [cartHydrated, setCartHydrated] = useState(false);
    const [cartError, setCartError] = useState(null);
    // Number of in-flight cart writes; >0 means a mutation is pending.
    const [pendingWrites, setPendingWrites] = useState(0);
    // True while a hydration load is in flight; distinct from cartHydrated
    // so consumers can show a loading state instead of an empty cart.
    const [isHydrating, setIsHydrating] = useState(false);

    // The ref is the source of truth for mutations between async writes.
    const cartItemsRef = useRef(cartItems);

    // Monotonically increasing load id; used to discard stale hydration
    // responses when the UID changes before a load completes.
    const cartLoadIdRef = useRef(0);
    // Serializes cart mutations so that concurrent add/update/remove calls
    // never overwrite each other's results.
    const mutationQueueRef = useRef(Promise.resolve());
    // Tracks the UID for which the cart is currently hydrated, so that a
    // previous user's cart is never exposed under a different UID.
    const currentUidRef = useRef(null);
    // Tracks the cart metadata revision observed at last hydrate/save, used
    // for revision fencing on writes.
    const cartRevisionRef = useRef(null);
    // Tracks the active Firestore subscription generation; callbacks from an
    // obsolete generation are ignored.
    const subscriptionGenRef = useRef(0);
    // Holds the active unsubscribe function for the live cart listener.
    const cartSubscriptionRef = useRef(null);
    // Once true, the subscription has delivered its initial snapshot.
    // Subsequent callbacks are treated as live remote updates.
    const subscriptionInitializedRef = useRef(false);
    // True once the initial hydration for the current UID has completed.
    // Subscription updates are ignored until hydration is done so that an
    // initial empty snapshot cannot overwrite freshly hydrated cart data.
    const hydrationCompleteRef = useRef(false);
    // True when a remote snapshot was skipped because a local write was
    // pending. Reconciliation is triggered after the final pending write
    // settles so the latest server state is eventually applied.
    const subscriptionSkippedRef = useRef(false);
    // Mirrors pendingWrites state so the subscription callback can read it
    // without forcing the auth-state effect to re-subscribe on every write.
    const pendingWritesRef = useRef(0);
    // Mirrors refreshCart so stale-write handlers can call it without forcing
    // callback recreation on every render. Initialized to null; set in the
    // effect below after refreshCart is defined.
    const refreshCartRef = useRef(null);

    const [isCartOpen, setIsCartOpen] = useState(false);
    // Ephemeral confirmation state for the add-to-cart toast. Not persisted.
    const [lastAdded, setLastAdded] = useState(null);

    // Forces consumers to re-evaluate recovery availability when Firebase
    // auth state changes (e.g. after anonymous sign-in or logout).
    const [, setAuthRevision] = useState(0);

    /**
     * Clear only the visible cart, leaving the persisted `cart` key intact.
     * Used on customer logout: the customer's persisted cart must survive.
     */
    const clearVisibleCart = useCallback(() => {
        cartItemsRef.current = [];
        setCartItems([]);
        setLastAdded(null);
        setCartHydrated(true);
        setCartError(null);
        setIsHydrating(false);
        currentUidRef.current = null;
    }, []);

    /**
     * Write the current guest cart to the durable handoff record.
     *
     * Only a guest session (no user, or an anonymous user) may write the
     * handoff. A signed-in customer must never overwrite the guest copy.
     * When an anonymous UID is known the record is bound to it immediately.
     */
    const persistGuestHandoff = useCallback((items) => {
        const identity = resolveIdentity();
        if (!identity.isGuest) return false;

        // Never overwrite a handoff that is already owned by another Firebase
        // identity (or whose owner cannot yet be confirmed). The original
        // binding and payload must survive intact.
        const existing = getGuestHandoffStatus(identity.uid);
        if (existing.status === HANDOFF_STATUS.MISMATCH) return false;
        if (
            existing.status === HANDOFF_STATUS.BOUND &&
            existing.reason === 'no-authenticated-identity'
        ) {
            return false;
        }

        const prepared = prepareGuestHandoff(items);
        if (!prepared) return false;

        if (identity.uid) {
            // Refusal here means the record is already bound to a different
            // identity; the original binding is intentionally preserved.
            bindGuestHandoffToUid(identity.uid, HANDOFF_IDENTITY.ANONYMOUS);
        }

        return true;
    }, []);

    /**
     * Lazily create an anonymous Firebase session (never on page load) and
     * bind the pending handoff to the returned UID.
     */
    const ensureAnonymousSession = useCallback(async () => {
        const current = authProvider.getCurrentUser();
        if (current) {
            if (current.isAnonymous && current.uid) {
                bindGuestHandoffToUid(current.uid, HANDOFF_IDENTITY.ANONYMOUS);
            }
            return current;
        }

        const persisted = authProvider.loadUser();
        if (persisted) {
            if (persisted.isAnonymous === true && persisted.id) {
                bindGuestHandoffToUid(
                    String(persisted.id),
                    HANDOFF_IDENTITY.ANONYMOUS
                );
            }
            return null;
        }

        try {
            const user = await authProvider.signInAnonymously();
            if (user?.uid) {
                bindGuestHandoffToUid(user.uid, HANDOFF_IDENTITY.ANONYMOUS);
            }
            return user;
        } catch {
            // Authentication failure must never discard the cart: the pending
            // handoff and the active cart key both remain on disk.
            return null;
        }
    }, []);

    /**
     * Hydrate the cart for the given UID. Uses a monotonically increasing
     * load id so that a stale response from a previous UID is never applied
     * to the current one. Never exposes one user's cart under another UID.
     */
    const hydrateCart = useCallback((uid) => {
        currentUidRef.current = uid;
        hydrationCompleteRef.current = false;

        const loadId = ++cartLoadIdRef.current;

        setIsHydrating(true);

        // Load cart items first so the visible cart is never delayed by
        // metadata lookup. Metadata (revision) is loaded separately below
        // so it cannot delay or race with cart item hydration.
        return loadCartItems(uid).then((items) => {
            if (loadId === cartLoadIdRef.current && currentUidRef.current === uid) {
                cartItemsRef.current = items;
                setCartItems(items);
                setCartHydrated(true);
                setCartError(null);
                setIsHydrating(false);
                hydrationCompleteRef.current = true;
            }
            return items;
        }).then(() => {
            // Load metadata (revision) after items are hydrated. This cannot
            // overwrite cartItems state, so it cannot race with mutations.
            return getCartMetadata(uid).catch(() => null).then((metadata) => {
                if (loadId === cartLoadIdRef.current && currentUidRef.current === uid) {
                    // Baseline the revision from stored metadata so that the next
                    // write is fenced against the current server revision.
                    cartRevisionRef.current =
                        metadata && Number.isSafeInteger(metadata.revision)
                            ? metadata.revision
                            : null;
                }
            });
        }).catch((err) => {
            if (loadId === cartLoadIdRef.current && currentUidRef.current === uid) {
                setCartHydrated(true);
                setCartError(err.message || 'Failed to load cart');
                setIsHydrating(false);
                hydrationCompleteRef.current = true;
            }
            return [];
        });
    }, []);

    /**
     * Re-hydrate the visible cart for the CURRENT Firebase identity.
     *
     * Used after a trusted server-side migration commits: the migration writes
     * the customer's Firestore cart directly, so the client must refetch it
     * rather than calculate or append anything locally. Waits for any queued
     * cart mutation first so a pending write cannot land after the refresh.
     */
    const refreshCart = useCallback(async () => {
        await mutationQueueRef.current.catch(() => {});
        const current = authProvider.getCurrentUser();
        const uid = current?.uid || currentUidRef.current || null;
        return hydrateCart(uid);
    }, [hydrateCart]);

    /**
     * Track Firebase auth state and hydrate the cart for the current UID.
     *
     * - On mount, hydrate for the initial UID (if any).
     *   When the UID changes, re-hydrate for the new UID; a previous user's
     *   cart is never exposed under a different UID (see hydrateCart load-id
     *   guard).
     * - Customer logout clears the visible cart without deleting the
     *   customer's persisted cart.
     * - Recovery is never performed automatically here.
     * - A live Firestore subscription is maintained for the current UID so
     *   remote cart changes (including guest-to-customer migrations from
     *   other tabs) are reflected in CartContext. The subscription is bound
     *   to a single UID and generation; it is torn down and recreated on
     *   every identity change.
     */
    useEffect(() => {
        const initial = authProvider.getCurrentUser();
        let previous = initial
            ? { uid: initial.uid, isAnonymous: Boolean(initial.isAnonymous) }
            : null;

        // Hydrate cart for the initial UID on mount.
        hydrateCart(previous?.uid);

        // Subscription state scoped to this effect instance.
        const subscriptionGen = ++subscriptionGenRef.current;
        let currentUidForSub = previous?.uid || null;

        const ensureSubscription = (uid) => {
            // Tear down any existing subscription for the previous UID.
            if (cartSubscriptionRef.current) {
                cartSubscriptionRef.current();
                cartSubscriptionRef.current = null;
            }
            currentUidForSub = uid;
            subscriptionInitializedRef.current = false;
            if (!uid) return;

            const unsubscribe = cartProvider.subscribeToCart(
                uid,
                (remoteItems) => {
                    // Ignore callbacks from an obsolete subscription
                    // generation or UID.
                    if (
                        subscriptionGenRef.current !== subscriptionGen ||
                        currentUidForSub !== uid
                    ) {
                        return;
                    }
                    // Ignore updates until the initial hydration for this UID
                    // has completed. An early empty snapshot must not wipe
                    // freshly hydrated cart data.
                    if (!hydrationCompleteRef.current) return;
                    // If a local mutation is in flight, do not let the remote
                    // snapshot overwrite newer local state. The pending write
                    // will resolve (or fail with stale-cart-revision and
                    // trigger a refresh), after which the latest server state
                    // is observed.
                    if (pendingWritesRef.current > 0) {
                        subscriptionSkippedRef.current = true;
                        return;
                    }

                    // The initial snapshot must not overwrite newer local
                    // mutations that were hydrated before the subscription
                    // was established. Only apply the initial snapshot when
                    // the local cart is empty; live updates after that always
                    // replace local state (server is authoritative).
                    if (!subscriptionInitializedRef.current) {
                        subscriptionInitializedRef.current = true;
                        if (remoteItems.length === 0 && cartItemsRef.current.length > 0) {
                            return;
                        }
                    }

                    try {
                        const nextRevision =
                            cartRevisionRef.current != null
                                ? cartRevisionRef.current + 1
                                : null;
                        cartItemsRef.current = remoteItems;
                        setCartItems(remoteItems);
                        setCartHydrated(true);
                        setCartError(null);
                        if (nextRevision != null) {
                            cartRevisionRef.current = nextRevision;
                        }
                    } catch (err) {
                        setCartError(err.message || 'Failed to apply cart update');
                    }
                },
                (error) => {
                    // Surface listener errors without silently clearing the cart.
                    if (
                        subscriptionGenRef.current === subscriptionGen &&
                        currentUidForSub === uid
                    ) {
                        setCartError(
                            error.message || 'Cart subscription error'
                        );
                    }
                }
            );
            cartSubscriptionRef.current = unsubscribe;
        };

        ensureSubscription(previous?.uid);

        const unsubscribe = authProvider.onAuthStateChanged((user) => {
            const next = user
                ? { uid: user.uid, isAnonymous: Boolean(user.isAnonymous) }
                : null;

            if (next?.uid && next.isAnonymous) {
                bindGuestHandoffToUid(next.uid, HANDOFF_IDENTITY.ANONYMOUS);
            }

            if (previous && !previous.isAnonymous && !next) {
                // Customer logged out: clear visible cart, do not re-hydrate.
                clearVisibleCart();
            } else if (!previous || previous.uid !== next?.uid) {
                // UID changed (or initial mount): hydrate for the new UID.
                hydrateCart(next?.uid);
            }

            previous = next;
            setAuthRevision((revision) => revision + 1);
        });

        return () => {
            unsubscribe();
            if (cartSubscriptionRef.current) {
                cartSubscriptionRef.current();
                cartSubscriptionRef.current = null;
            }
        };
    }, [clearVisibleCart, hydrateCart]);

    // Keep refs in sync with state so the subscription callback and stale-write
    // handlers can read them without forcing callback/effect recreation.
    useEffect(() => {
        pendingWritesRef.current = pendingWrites;
    }, [pendingWrites]);
    useEffect(() => {
        refreshCartRef.current = refreshCart;
    }, [refreshCart]);

    /**
     * Durably persist the guest cart before any identity-changing
     * authentication operation. Writes the active `cart:v2` key and the
     * `cart:handoff` record.
     */
    const prepareGuestCart = useCallback(async () => {
        await saveCartItems(cartItemsRef.current, {
            expectedRevision: cartRevisionRef.current,
        });
        cartRevisionRef.current =
            cartRevisionRef.current != null
                ? cartRevisionRef.current + 1
                : 1;
        return persistGuestHandoff(cartItemsRef.current);
    }, [persistGuestHandoff]);

    /**
     * Build the canonical PKR cart totals. Only resolved (PKR) lines
     * contribute to the subtotal. Unresolved legacy lines are preserved but
     * excluded from the PKR total.
     */
    const cartTotals = useMemo(() => {
        let subtotal = createMoney(0);
        let resolvedLineCount = 0;
        let unresolvedLineCount = 0;
        let unitCount = 0;

        for (const item of cartItems) {
            unitCount += Number.isSafeInteger(item.quantity) ? item.quantity : 0;
            if (
                item.priceStatus === 'resolved' &&
                isValidMoney(item.unitPrice)
            ) {
                subtotal = addMoney(
                    subtotal,
                    multiplyMoney(item.unitPrice, item.quantity)
                );
                resolvedLineCount += 1;
            } else {
                unresolvedLineCount += 1;
            }
        }

        const shipping = createMoney(0);
        const tax = createMoney(0);
        const total = addMoney(addMoney(subtotal, shipping), tax);

        return {
            subtotal,
            shipping,
            tax,
            total,
            totalOverflowQuantity: cartItems.reduce(
                (sum, item) => sum + (Number.isSafeInteger(item.overflowQuantity) ? item.overflowQuantity : 0),
                0
            ),
            complete: unresolvedLineCount === 0,
            resolvedLineCount,
            unresolvedLineCount,
            unitCount,
            lineCount: cartItems.length,
        };
    }, [cartItems]);

    // Backwards-compatible numeric subtotal in minor units for existing
    // consumers. Prefer `cartTotals` in new UI.
    const cartTotal = cartTotals.subtotal.amountMinor;

    const addToCart = useCallback(async (product) => {
        // Atomically chain onto the mutation queue BEFORE reading state, so
        // concurrent addToCart calls serialize: each call reads the latest
        // cartItemsRef.current inside its own queue callback, never a stale
        // snapshot. The save is done directly here (not via commitCart) to
        // avoid re-entering the queue and causing a deadlock.
        const queueEntry = mutationQueueRef.current.then(async () => {
            const prevItems = cartItemsRef.current;
            const existingItem = prevItems.find((item) => item.id === product.id);

            let newItems;
            if (existingItem) {
                const { quantity, overflowQuantity } = splitQuantity(
                    existingItem.quantity + 1,
                    MAX_QUANTITY_PER_ITEM
                );
                newItems = prevItems.map((item) =>
                    item.id === product.id
                        ? {
                              ...item,
                              quantity,
                              overflowQuantity,
                              updatedAt: Date.now(),
                          }
                        : item
                );
            } else {
                const { quantity, overflowQuantity } = splitQuantity(
                    1,
                    MAX_QUANTITY_PER_ITEM
                );
                // Resolve the unit price to PKR money when possible. Legacy or
                // ambiguous prices are preserved as unresolved entries and never
                // silently reinterpreted as PKR.
                let unitPrice = null;
                let legacyPrice = null;
                let priceStatus = 'missing';
                if (isValidMoney(product.price) && product.price.currency === 'PKR') {
                    unitPrice = product.price;
                    priceStatus = 'resolved';
                } else if (typeof product.price === 'string') {
                    const parsed = parsePKRDisplay(product.price);
                    if (parsed.ok) {
                        unitPrice = parsed.money;
                        priceStatus = 'resolved';
                    } else {
                        legacyPrice = product.price;
                        priceStatus = parsed.reason;
                    }
                } else if (typeof product.price === 'number') {
                    legacyPrice = String(product.price);
                    priceStatus = 'ambiguous-currency';
                }

                newItems = [
                    ...prevItems,
                    {
                        ...product,
                        id: product.id,
                        productId: product.id,
                        source: 'catalog',
                        quantity,
                        overflowQuantity,
                        unitPrice,
                        legacyPrice,
                        priceStatus,
                        addedAt: Date.now(),
                        updatedAt: Date.now(),
                    },
                ];
            }

            setPendingWrites((n) => n + 1);
            try {
                await saveCartItems(newItems, {
                    expectedRevision: cartRevisionRef.current,
                });
                cartItemsRef.current = newItems;
                setCartItems(newItems);
                setCartHydrated(true);
                setCartError(null);
                cartRevisionRef.current =
                    cartRevisionRef.current != null
                        ? cartRevisionRef.current + 1
                        : 1;
            } catch (err) {
                if (err.message && err.message.includes('stale-cart-revision')) {
                    // A concurrent operation (including a migration) advanced
                    // the cart revision. Discard the stale local write and
                    // refresh from the server so the next mutation is based on
                    // current state.
                    setCartError(null);
                    subscriptionSkippedRef.current = false;
                    await refreshCartRef.current();
                } else {
                    setCartError(err.message || 'Failed to save cart');
                }
            } finally {
                setPendingWrites((n) => n - 1);
                if (subscriptionSkippedRef.current) {
                    subscriptionSkippedRef.current = false;
                    refreshCartRef.current().catch(() => {});
                }
            }

            persistGuestHandoff(newItems);
            await ensureAnonymousSession();

            // CP5.4: fire-and-forget one-time guest cart claim. Must never
            // block or fail the cart mutation; the server owns all authority
            // and the local token is only a handle to hand to the sign-in
            // screen. Inert unless the integration flag is enabled.
            maybeCreateGuestCartClaim(authProvider);

            setLastAdded({
                id: product.id,
                name: product.name || 'Item',
                image: product.image || '',
                addedAt: Date.now(),
            });
        });
        mutationQueueRef.current = queueEntry;
        await queueEntry;
    }, [persistGuestHandoff, ensureAnonymousSession]);

    const dismissLastAdded = useCallback(() => setLastAdded(null), []);

    const removeFromCart = useCallback(async (productId) => {
        const queueEntry = mutationQueueRef.current.then(async () => {
            const prevItems = cartItemsRef.current;
            const nextItems = prevItems.filter((item) => item.id !== productId);

            setPendingWrites((n) => n + 1);
            try {
                await saveCartItems(nextItems, {
                    expectedRevision: cartRevisionRef.current,
                });
                cartItemsRef.current = nextItems;
                setCartItems(nextItems);
                setCartHydrated(true);
                setCartError(null);
                cartRevisionRef.current =
                    cartRevisionRef.current != null
                        ? cartRevisionRef.current + 1
                        : 1;
            } catch (err) {
                if (err.message && err.message.includes('stale-cart-revision')) {
                    setCartError(null);
                    subscriptionSkippedRef.current = false;
                    await refreshCartRef.current();
                } else {
                    setCartError(err.message || 'Failed to save cart');
                }
            } finally {
                setPendingWrites((n) => n - 1);
                if (subscriptionSkippedRef.current) {
                    subscriptionSkippedRef.current = false;
                    refreshCartRef.current().catch(() => {});
                }
            }
        });
        mutationQueueRef.current = queueEntry;
        await queueEntry;
    }, []);

    const updateQuantity = useCallback(async (productId, quantity) => {
        if (quantity < 1) {
            await removeFromCart(productId);
            return;
        }
        const { quantity: allowed, overflowQuantity } = splitQuantity(
            quantity,
            MAX_QUANTITY_PER_ITEM
        );
        const queueEntry = mutationQueueRef.current.then(async () => {
            const prevItems = cartItemsRef.current;
            const nextItems = prevItems.map((item) =>
                item.id === productId
                    ? { ...item, quantity: allowed, overflowQuantity, updatedAt: Date.now() }
                    : item
            );

            setPendingWrites((n) => n + 1);
            try {
                await saveCartItems(nextItems, {
                    expectedRevision: cartRevisionRef.current,
                });
                cartItemsRef.current = nextItems;
                setCartItems(nextItems);
                setCartHydrated(true);
                setCartError(null);
                cartRevisionRef.current =
                    cartRevisionRef.current != null
                        ? cartRevisionRef.current + 1
                        : 1;
            } catch (err) {
                if (err.message && err.message.includes('stale-cart-revision')) {
                    setCartError(null);
                    subscriptionSkippedRef.current = false;
                    await refreshCartRef.current();
                } else {
                    setCartError(err.message || 'Failed to save cart');
                }
            } finally {
                setPendingWrites((n) => n - 1);
                if (subscriptionSkippedRef.current) {
                    subscriptionSkippedRef.current = false;
                    refreshCartRef.current().catch(() => {});
                }
            }
        });
        mutationQueueRef.current = queueEntry;
        await queueEntry;
    }, [removeFromCart]);

    const clearCart = useCallback(async () => {
        const queueEntry = mutationQueueRef.current.then(async () => {
            setPendingWrites((n) => n + 1);
            try {
                await saveCartItems([], {
                    expectedRevision: cartRevisionRef.current,
                });
                cartItemsRef.current = [];
                setCartItems([]);
                setCartHydrated(true);
                setCartError(null);
                cartRevisionRef.current =
                    cartRevisionRef.current != null
                        ? cartRevisionRef.current + 1
                        : 1;
            } catch (err) {
                if (err.message && err.message.includes('stale-cart-revision')) {
                    setCartError(null);
                    subscriptionSkippedRef.current = false;
                    await refreshCartRef.current();
                } else {
                    setCartError(err.message || 'Failed to save cart');
                }
            } finally {
                setPendingWrites((n) => n - 1);
                if (subscriptionSkippedRef.current) {
                    subscriptionSkippedRef.current = false;
                    refreshCartRef.current().catch(() => {});
                }
            }
            setLastAdded(null);
        });
        mutationQueueRef.current = queueEntry;
        await queueEntry;
    }, []);

    const cartCount = cartItems.reduce(
        (total, item) => total + (Number.isSafeInteger(item.quantity) ? item.quantity : 0),
        0
    );

    /**
     * Describe whether an explicit guest-cart recovery is currently allowed.
     * Never reads or exposes the handoff items.
     *
     * Recovery requires: authenticated Firebase identity, a matching bound
     * UID, a non-empty handoff, and an empty visible cart.
     */
    const getGuestCartRecoveryStatus = useCallback(() => {
        const identity = resolveIdentity();

        if (!identity.uid) {
            return {
                recoverable: false,
                reason: 'no-authenticated-identity',
                itemCount: 0,
            };
        }

        const status = getGuestHandoffStatus(identity.uid);

        if (!status.recoverable) {
            return {
                recoverable: false,
                reason: status.reason,
                itemCount: status.itemCount,
            };
        }

        if (cartItemsRef.current.length > 0) {
            return {
                recoverable: false,
                reason: 'cart-not-empty',
                itemCount: status.itemCount,
            };
        }

        return {
            recoverable: true,
            reason: 'available',
            itemCount: status.itemCount,
        };
    }, []);

    /**
     * Explicit, user-triggered recovery of the guest cart.
     *
     * - Verifies the current Firebase UID against the handoff binding.
     * - Refuses to overwrite a non-empty cart.
     * - Never clears or mutates the handoff.
     * - A repeated call after a successful restore is a no-op ("cart-not-empty")
     *   so items are never duplicated.
     *
     * @returns {{ ok: boolean, reason: string, items?: Array<object> }}
     */
    const recoverGuestCart = useCallback(async () => {
        const identity = resolveIdentity();

        if (!identity.uid) {
            return { ok: false, reason: 'no-authenticated-identity' };
        }

        const status = getGuestHandoffStatus(identity.uid);
        if (!status.recoverable) {
            return { ok: false, reason: status.reason };
        }

        if (cartItemsRef.current.length > 0) {
            return { ok: false, reason: 'cart-not-empty' };
        }

        const items = recoverGuestHandoff(identity.uid);
        if (!items || items.length === 0) {
            return { ok: false, reason: 'no-handoff' };
        }

        await saveCartItems(items, {
            expectedRevision: cartRevisionRef.current,
        });
        cartRevisionRef.current =
            cartRevisionRef.current != null
                ? cartRevisionRef.current + 1
                : 1;
        cartItemsRef.current = items;
        setCartItems(items);
        return { ok: true, reason: 'restored', items };
    }, []);

    return (
        <CartContext.Provider
            value={{
                cartItems,
                addToCart,
                removeFromCart,
                updateQuantity,
                clearCart,
                cartCount,
                cartTotal,
                cartTotals,
                cartHydrated,
                cartError,
                pendingWrites,
                isHydrating,
                isCartOpen,
                setIsCartOpen,
                toggleCart: () => setIsCartOpen(!isCartOpen),
                lastAdded,
                dismissLastAdded,
                prepareGuestCart,
                recoverGuestCart,
                getGuestCartRecoveryStatus,
                refreshCart,
            }}
        >
            {children}
        </CartContext.Provider>
    );
};
