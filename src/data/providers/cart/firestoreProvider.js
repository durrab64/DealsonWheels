/**
 * Real Firestore cart provider (CP5.2B).
 *
 * Implements the approved CP5.2 cart contract against Firestore with the
 * schema enforced by the deployed CP5.3 Security Rules:
 *
 *   carts/{uid}                     cart metadata document (uid-scoped)
 *   carts/{uid}/items/{productId}   one stable document per cart line
 *
 * Provider contract (identical surface to the mock async provider):
 *   CART_STORAGE_KEY: 'cart'            (legacy, read-only; unused here)
 *   V2_CART_STORAGE_KEY: 'cart:v2'      (canonical localStorage key, unused)
 *   loadCartItems(): Promise<Array<object>>
 *   saveCartItems(items: Array<object>): Promise<boolean>
 *   addOrUpdateCartLine(uid, productId, line): Promise<boolean>
 *   removeCartLine(uid, productId): Promise<boolean>
 *   clearCartLines(uid): Promise<boolean>
 *   subscribeToCart(uid, callback): () => void
 *
 * Behavior and guarantees:
 * - UID isolation: every operation resolves the current Firebase Auth UID via
 *   `authProvider.getCurrentUser()` and only ever touches `carts/{that uid}`.
 *   The uid is captured at operation start and re-verified inside the write
 *   transaction; an identity change aborts the write instead of writing
 *   another user's cart. There is never a fallback to another UID's data.
 * - No UID (unauthenticated): loads resolve to an empty array and saves
 *   reject with `cart-provider-unauthenticated`. Persistence for guests
 *   continues to flow through the CP3 localStorage guest handoff.
 * - Money: integer paisa with explicit `currency: 'PKR'` (D1/D4). Invalid
 *   money values reject the save instead of being coerced or dropped.
 * - Quantities: integers 1..99 per line with `overflowQuantity` preserved
 *   (D14). Overflow is never silently discarded.
 * - Legacy/unresolved entries (`source: 'legacy'`, `productId: null`,
 *   `priceStatus` unresolved) are persisted as their own documents and
 *   excluded from nothing: they round-trip exactly like catalog lines.
 * - Whole-cart saves are executed inside `runTransaction`: the delete set is
 *   computed from a fresh read inside the transaction, so concurrent writers
 *   cannot silently resurrect or clobber each other's lines.
 * - The persisted line document contains only the schema fields whitelisted
 *   by the deployed Security Rules. Transient fields (`mergeKey`,
 *   `guestQuantity`, `customerQuantity`, original catalog extras such as
 *   `price`) are intentionally not persisted; the canonical money fields are
 *   `unitPrice` / `legacyPrice` / `priceStatus`.
 * - Permission-denied and network errors propagate as rejections; the caller
 *   (cartStorage) converts them to `false` and the CartContext mutation queue
 *   records the failure without poisoning subsequent mutations.
 */

import { authProvider } from '../auth/firebaseAuthProvider.js';
import { getFirestoreDb } from '../../../firebase/firestore.js';
import { CURRENCY, isValidMoney } from '../../money.js';
import { MAX_QUANTITY_PER_ITEM } from '../../cartLimits.js';

export const CART_STORAGE_KEY = 'cart';
export const V2_CART_STORAGE_KEY = 'cart:v2';

export const CART_SCHEMA = 'dealsonwheels.cart';
export const CART_SCHEMA_VERSION = 2;

const PRICE_STATUSES = [
    'resolved',
    'unsupported-currency',
    'ambiguous-currency',
    'invalid',
    'missing',
];

// ---------------------------------------------------------------------------
// Identity resolution
// ---------------------------------------------------------------------------

const resolveCurrentUser = () => {
    try {
        return authProvider.getCurrentUser();
    } catch {
        return null;
    }
};

const resolveCurrentUid = () => {
    const user = resolveCurrentUser();
    if (user && typeof user.uid === 'string' && user.uid.length > 0) {
        return user.uid;
    }
    return null;
};

const resolveIdentityType = () => {
    const user = resolveCurrentUser();
    return user && user.isAnonymous === false ? 'customer' : 'anonymous';
};

// ---------------------------------------------------------------------------
// Line document mapping (schema whitelisted by the deployed Security Rules)
// ---------------------------------------------------------------------------

const isLegacyEntry = (item) =>
    item.source === 'legacy' ||
    item.productId == null ||
    (typeof item.id === 'string' &&
        item.id.startsWith('__legacy__') &&
        item.productId !== item.id);

const docIdForItem = (item) => {
    if (isLegacyEntry(item)) {
        const docId = typeof item.id === 'string' && item.id ? item.id : null;
        if (!docId) {
            throw new Error(
                'invalid-cart-item: legacy entry has no stable id'
            );
        }
        return { legacy: true, docId };
    }
    const productId =
        typeof item.productId === 'string' && item.productId
            ? item.productId
            : item.id;
    if (typeof productId !== 'string' || !productId) {
        throw new Error(
            'invalid-cart-item: catalog entry has no stable product id'
        );
    }
    return { legacy: false, docId: productId };
};

/**
 * Validate and normalize one context cart item into the Firestore document
 * shape. Throws `invalid-cart-item` errors for data the deployed Security
 * Rules would reject, so malformed saves fail loudly before any write.
 */
export const prepareItemDoc = (item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new Error('invalid-cart-item: entry is not an object');
    }

    const { legacy, docId } = docIdForItem(item);

    const rawQuantity = Number(item.quantity);
    if (!Number.isSafeInteger(rawQuantity)) {
        throw new Error(
            `invalid-cart-item: quantity is missing or not an integer for "${docId}"`
        );
    }
    const quantity = rawQuantity;
    if (quantity < 1 || quantity > MAX_QUANTITY_PER_ITEM) {
        throw new Error(
            `invalid-cart-item: quantity must be between 1 and ${MAX_QUANTITY_PER_ITEM} for "${docId}"`
        );
    }

    const overflowQuantity =
        Number.isSafeInteger(item.overflowQuantity) && item.overflowQuantity >= 0
            ? item.overflowQuantity
            : 0;

    let unitPrice = null;
    if (item.unitPrice != null) {
        if (!isValidMoney(item.unitPrice)) {
            throw new Error(
                `invalid-cart-item: unitPrice is not valid PKR money for "${docId}"`
            );
        }
        unitPrice = {
            currency: item.unitPrice.currency,
            amountMinor: item.unitPrice.amountMinor,
        };
    }

    const priceStatus = PRICE_STATUSES.includes(item.priceStatus)
        ? item.priceStatus
        : 'missing';

    return {
        docId,
        data: {
            productId: legacy ? null : docId,
            source: legacy ? 'legacy' : 'catalog',
            name: typeof item.name === 'string' ? item.name : '',
            description:
                typeof item.description === 'string' ? item.description : null,
            image: typeof item.image === 'string' ? item.image : null,
            quantity,
            overflowQuantity,
            unitPrice,
            legacyPrice:
                typeof item.legacyPrice === 'string' ? item.legacyPrice : null,
            priceStatus,
            priceStatusDetail:
                typeof item.priceStatusDetail === 'string'
                    ? item.priceStatusDetail
                    : null,
            addedAt: Number.isSafeInteger(item.addedAt) ? item.addedAt : Date.now(),
            updatedAt: Date.now(),
        },
    };
};

/**
 * Map a stored item document back into the context cart item shape.
 * `id` is reconstructed from the document ID (stable product identity, D5).
 */
export const docToContextItem = (snapshot) => {
    const data = snapshot.data();
    const docId = snapshot.id;
    const legacy = data.source === 'legacy' || data.productId == null;
    return {
        ...data,
        id: docId,
        productId: legacy
            ? null
            : typeof data.productId === 'string' && data.productId
              ? data.productId
              : docId,
    };
};

// ---------------------------------------------------------------------------
// Cart metadata document
// ---------------------------------------------------------------------------

export const toMetaDoc = (uid, items, currentRevision = 0) => {
    let unitCount = 0;
    let totalOverflowQuantity = 0;
    let unresolvedLineCount = 0;
    let resolvedLineCount = 0;

    items.forEach((item) => {
        if (Number.isSafeInteger(item.quantity)) {
            unitCount += item.quantity;
        }
        if (Number.isSafeInteger(item.overflowQuantity)) {
            totalOverflowQuantity += item.overflowQuantity;
        }
        if (item.unitPrice == null) {
            unresolvedLineCount += 1;
        } else {
            resolvedLineCount += 1;
        }
    });

    return {
        schema: CART_SCHEMA,
        version: CART_SCHEMA_VERSION,
        currency: CURRENCY,
        uid,
        identityType: resolveIdentityType(),
        itemCount: items.length,
        unitCount,
        totalOverflowQuantity,
        unresolvedLineCount,
        resolvedLineCount,
        updatedAt: Date.now(),
        syncedAt: Date.now(),
        pendingWrites: 0,
        lastError: null,
        revision:
            Number.isSafeInteger(currentRevision) && currentRevision >= 0
                ? currentRevision + 1
                : 1,
    };
};

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export const cartProvider = {
    CART_STORAGE_KEY,
    V2_CART_STORAGE_KEY,
    CART_SCHEMA,
    CART_SCHEMA_VERSION,

    /**
     * Load the current user's cart line documents.
     * Unauthenticated loads resolve to an empty array; permission-denied and
     * network errors reject (no cross-user fallback, ever).
     */
    async loadCartItems() {
        const uid = resolveCurrentUid();
        if (!uid) return [];

        const db = await getFirestoreDb();
        const { collection, getDocs } = await import('firebase/firestore');
        const snapshot = await getDocs(collection(db, 'carts', uid, 'items'));
        return snapshot.docs.map(docToContextItem);
    },

    /**
     * Persist the whole cart for the current user inside a single
     * transaction: upsert every desired line, delete stored lines that are no
     * longer desired, and refresh the metadata document. The delete set is
     * computed from a fresh in-transaction read so concurrent writers cannot
     * overwrite each other's lines based on stale state.
     *
     * Revision fencing (CP5.6): when `options.expectedRevision` is provided,
     * the transaction verifies the stored metadata revision matches before
     * writing. If a concurrent operation (including a guest-to-customer
     * migration) has advanced the revision, the save rejects with
     * `stale-cart-revision` instead of overwriting newer state. The metadata
     * document revision is always incremented on every successful write.
     *
     * @param {Array<object>} items
     * @param {{ expectedRevision?: number }} [options]
     */
    async saveCartItems(items, options = {}) {
        if (!Array.isArray(items)) {
            throw new Error('invalid-cart-items: items must be an array');
        }
        const uid = resolveCurrentUid();
        if (!uid) {
            throw new Error('cart-provider-unauthenticated');
        }
        const prepared = items.map((item, index) => {
            try {
                return prepareItemDoc(item);
            } catch (error) {
                throw new Error(`${error.message} (item index ${index})`);
            }
        });

        const db = await getFirestoreDb();
        const fs = await import('firebase/firestore');

        await fs.runTransaction(db, async (transaction) => {
            // Re-verify identity inside the transaction: an auth change while
            // this operation is pending must abort, never write another UID.
            const user = resolveCurrentUser();
            if (!user || user.uid !== uid) {
                throw new Error(
                    'cart-provider-identity-changed: authenticated identity changed during save'
                );
            }

            const itemsRef = fs.collection(db, 'carts', uid, 'items');

            // Fresh (non-transactional) read of the stored line documents. It
            // is re-executed on every transaction retry attempt, so the
            // delete set is always computed from current committed state.
            const snapshot = await fs.getDocs(itemsRef);
            const existingIds = new Set(snapshot.docs.map((docSnap) => docSnap.id));
            const desiredIds = new Set(prepared.map((p) => p.docId));

            // Transactional read of the cart metadata document. Every save
            // writes this document, so it acts as the serialization point:
            // concurrent saves conflict here and the transaction retries with
            // a fresh items read instead of silently overwriting each other.
            const metaRef = fs.doc(db, 'carts', uid);
            const metaSnap = await transaction.get(metaRef);
            let currentRevision = 0;
            if (metaSnap.exists) {
                const meta = metaSnap.data() || {};
                currentRevision =
                    Number.isSafeInteger(meta.revision) && meta.revision >= 0
                        ? meta.revision
                        : 0;
            }

            // Revision fence: reject stale writes that are based on an older
            // revision than what is currently stored. This prevents a delayed
            // pre-migration save from overwriting a post-migration merged cart,
            // and prevents concurrent writers from silently clobbering each
            // other's unrelated line changes.
            const expectedRevision = options.expectedRevision;
            if (
                typeof expectedRevision === 'number' &&
                currentRevision !== expectedRevision
            ) {
                throw new Error(
                    `stale-cart-revision: cart revision ${currentRevision} does not match expected ${expectedRevision}`
                );
            }

            prepared.forEach((p) => {
                transaction.set(fs.doc(db, 'carts', uid, 'items', p.docId), p.data);
            });
            existingIds.forEach((id) => {
                if (!desiredIds.has(id)) {
                    transaction.delete(fs.doc(db, 'carts', uid, 'items', id));
                }
            });
            transaction.set(
                metaRef,
                toMetaDoc(uid, items, currentRevision)
            );
        });
        return true;
    },

    /**
     * Add or update a single line for the given UID. The uid argument must
     * match the current authenticated UID; a mismatch rejects instead of
     * writing into another user's cart.
     */
    async addOrUpdateCartLine(uid, productId, line) {
        const currentUid = resolveCurrentUid();
        if (!currentUid) {
            throw new Error('cart-provider-unauthenticated');
        }
        if (uid !== currentUid) {
            throw new Error(
                'cart-provider-uid-mismatch: cannot modify another user cart'
            );
        }
        const current = await this.loadCartItems();
        const existingIndex = current.findIndex(
            (item) => item.id === productId
        );
        const merged = {
            ...line,
            id: productId,
            productId,
            source: line && line.source === 'legacy' ? 'legacy' : 'catalog',
            addedAt:
                existingIndex >= 0 && current[existingIndex].addedAt
                    ? current[existingIndex].addedAt
                    : Date.now(),
            updatedAt: Date.now(),
        };
        const nextItems =
            existingIndex >= 0
                ? current.map((item, index) =>
                      index === existingIndex ? merged : item
                  )
                : [...current, merged];
        return this.saveCartItems(nextItems);
    },

    /**
     * Remove a single line for the given UID.
     */
    async removeCartLine(uid, productId) {
        const currentUid = resolveCurrentUid();
        if (!currentUid) {
            throw new Error('cart-provider-unauthenticated');
        }
        if (uid !== currentUid) {
            throw new Error(
                'cart-provider-uid-mismatch: cannot modify another user cart'
            );
        }
        const current = await this.loadCartItems();
        return this.saveCartItems(
            current.filter((item) => item.id !== productId)
        );
    },

    /**
     * Clear all lines for the given UID (metadata document is refreshed).
     */
    async clearCartLines(uid) {
        const currentUid = resolveCurrentUid();
        if (!currentUid) {
            throw new Error('cart-provider-unauthenticated');
        }
        if (uid !== currentUid) {
            throw new Error(
                'cart-provider-uid-mismatch: cannot modify another user cart'
            );
        }
        return this.saveCartItems([]);
    },

    /**
     * Read the cart metadata document for the given UID, including the
     * current revision. Returns null when no cart metadata exists.
     * UID-scoped: only the current authenticated UID's metadata is returned.
     */
    async getCartMetadata(uid) {
        const currentUid = resolveCurrentUid();
        if (!currentUid || uid !== currentUid) {
            return null;
        }

        const db = await getFirestoreDb();
        const { doc, getDoc } = await import('firebase/firestore');
        const snap = await getDoc(doc(db, 'carts', uid));
        if (!snap.exists) return null;
        return snap.data();
    },

    /**
     * Subscribe to real-time cart changes for a uid via onSnapshot.
     * Returns an unsubscribe function. Callers (future CartContext listener
     * wiring) must resubscribe per identity change; the subscription is bound
     * to the uid passed here and never follows an identity switch silently.
     */
    subscribeToCart(uid, callback) {
        if (typeof callback !== 'function') {
            return () => {};
        }
        if (typeof uid !== 'string' || !uid) {
            callback([]);
            return () => {};
        }

        let cancelled = false;
        let unsubscribe = null;

        getFirestoreDb()
            .then(async (db) => {
                if (cancelled) return;
                const { collection, onSnapshot } = await import(
                    'firebase/firestore'
                );
                if (cancelled) return;
                unsubscribe = onSnapshot(
                    collection(db, 'carts', uid, 'items'),
                    (snapshot) => {
                        callback(snapshot.docs.map(docToContextItem));
                    },
                    (error) => {
                        console.error('cart subscription error', error);
                    }
                );
            })
            .catch((error) => {
                console.error('cart subscription unavailable', error);
            });

        return () => {
            cancelled = true;
            if (unsubscribe) unsubscribe();
        };
    },
};
