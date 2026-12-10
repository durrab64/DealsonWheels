/**
 * Mock asynchronous cart provider for CP5.2A.
 *
 * Wraps the existing localStorage-backed cart behavior with promise-based
 * methods and simulated asynchronous latency. Does NOT connect to Firestore.
 * Used for developing and testing the async cart contract before real
 * Firestore integration (CP5.2B / CP5.3).
 *
 * Provider contract:
 *   CART_STORAGE_KEY: 'cart'            (legacy, read-only)
 *   V2_CART_STORAGE_KEY: 'cart:v2'      (canonical, new writes)
 *   loadCartItems(): Promise<Array<object>>
 *   saveCartItems(items: Array<object>): Promise<boolean>
 *   addOrUpdateCartLine(uid, productId, line): Promise<boolean>
 *   removeCartLine(uid, productId): Promise<boolean>
 *   clearCartLines(uid): Promise<boolean>
 *   subscribeToCart(uid, callback): () => void
 */

import { parsePKRDisplay } from '../../money.js';

export const CART_STORAGE_KEY = 'cart';
export const V2_CART_STORAGE_KEY = 'cart:v2';

// Configurable simulated latency (ms). Tests can override for determinism.
// Zero by default so tests run fast; set to a positive value to simulate
// realistic async behavior.
let SIMULATED_LATENCY_MS = 0;

export const setSimulatedLatency = (ms) => {
    SIMULATED_LATENCY_MS = Math.max(0, Math.floor(ms));
};

const delay = () =>
    SIMULATED_LATENCY_MS > 0
        ? new Promise((resolve) => setTimeout(resolve, SIMULATED_LATENCY_MS))
        : Promise.resolve();

const isValidCartItem = (item) =>
    Boolean(item) &&
    typeof item === 'object' &&
    (typeof item.id === 'string' || typeof item.id === 'number') &&
    typeof item.name === 'string';

const normalizeQuantity = (quantity) => {
    if (
        typeof quantity === 'number' &&
        Number.isFinite(quantity) &&
        quantity > 0
    ) {
        return Math.floor(quantity);
    }
    return 1;
};

const adaptLegacyItem = (item) => {
    const quantity = normalizeQuantity(item.quantity);
    const price = item.price;
    let unitPrice = null;
    let legacyPrice = null;
    let priceStatus = 'missing';
    let priceStatusDetail = 'No price field on the legacy cart item.';

    if (typeof price === 'string') {
        const trimmed = price.trim();
        if (trimmed.length > 0) {
            const parsed = parsePKRDisplay(trimmed);
            if (parsed.ok) {
                unitPrice = parsed.money;
                priceStatus = 'resolved';
                priceStatusDetail = 'Legacy PKR price resolved to integer paisa.';
            } else if (parsed.reason === 'unsupported-currency') {
                legacyPrice = trimmed;
                priceStatus = 'unsupported-currency';
                priceStatusDetail =
                    'Legacy price uses a non-PKR symbol and is not converted to PKR.';
            } else {
                legacyPrice = trimmed;
                priceStatus = 'invalid';
                priceStatusDetail =
                    'Legacy price string is malformed and is not converted to PKR.';
            }
        }
    } else if (typeof price === 'number') {
        legacyPrice = String(price);
        priceStatus = 'ambiguous-currency';
        priceStatusDetail =
            'Legacy price is a bare number with no currency signal.';
    }

    return {
        ...item,
        id: item.id,
        productId: null,
        source: 'legacy',
        quantity,
        unitPrice,
        legacyPrice,
        priceStatus,
        priceStatusDetail,
        addedAt: item.addedAt || Date.now(),
        updatedAt: Date.now(),
    };
};

const readV2FromStorage = () => {
    try {
        const saved = localStorage.getItem(V2_CART_STORAGE_KEY);
        if (saved === null || saved === undefined || saved === '') {
            return null; // No v2 data; fall through to legacy
        }
        const parsed = JSON.parse(saved);
        if (
            Boolean(parsed) &&
            typeof parsed === 'object' &&
            !Array.isArray(parsed) &&
            parsed.schema === 'dealsonwheels.cart' &&
            parsed.version === 2 &&
            Array.isArray(parsed.items)
        ) {
            return parsed.items.map((item) => ({
                ...item,
                quantity: normalizeQuantity(item.quantity),
            }));
        }
        // v2 key exists but content is invalid: do not fall back to legacy.
        return [];
    } catch {
        return [];
    }
};

/**
 * Read the full v2 cart object from localStorage, including metadata fields
 * such as revision. Used by getCartMetadata and saveCartItems for revision
 * fencing. Returns null when no valid v2 cart exists.
 */
const readV2Metadata = () => {
    try {
        const saved = localStorage.getItem(V2_CART_STORAGE_KEY);
        if (saved === null || saved === undefined || saved === '') {
            return null;
        }
        const parsed = JSON.parse(saved);
        if (
            Boolean(parsed) &&
            typeof parsed === 'object' &&
            !Array.isArray(parsed) &&
            parsed.schema === 'dealsonwheels.cart' &&
            parsed.version === 2
        ) {
            return parsed;
        }
        return null;
    } catch {
        return null;
    }
};

const writeV2ToStorage = (items, currentRevision = 0) => {
    try {
        localStorage.setItem(
            V2_CART_STORAGE_KEY,
            JSON.stringify({
                schema: 'dealsonwheels.cart',
                version: 2,
                currency: 'PKR',
                items: items.map((item) => ({
                    ...item,
                    quantity: normalizeQuantity(item.quantity),
                })),
                updatedAt: Date.now(),
                revision: currentRevision + 1,
            })
        );
        return true;
    } catch (error) {
        console.error('Error saving cart to localStorage', error);
        return false;
    }
};

export const cartProvider = {
    CART_STORAGE_KEY,
    V2_CART_STORAGE_KEY,

    /**
     * Load cart items from localStorage (v2 authoritative, legacy v1 fallback).
     * Always returns a promise; resolves after simulated latency.
     */
    async loadCartItems() {
        await delay();

        const v2Items = readV2FromStorage();
        if (v2Items !== null) return v2Items;

        try {
            const legacyRaw = localStorage.getItem(CART_STORAGE_KEY);
            if (!legacyRaw) return [];
            const legacy = JSON.parse(legacyRaw);
            if (!Array.isArray(legacy)) return [];
            return legacy.filter(isValidCartItem).map(adaptLegacyItem);
        } catch {
            return [];
        }
    },

    /**
     * Persist cart items to localStorage v2 key only.
     * The legacy cart key and the guest handoff key are never written here.
     *
     * @param {Array<object>} items
     * @param {{ expectedRevision?: number }} [options]
     */
    async saveCartItems(items, options = {}) {
        await delay();
        const current = readV2Metadata();
        const currentRevision = current && current.revision != null ? current.revision : 0;
        if (
            options.expectedRevision != null &&
            currentRevision !== options.expectedRevision
        ) {
            throw new Error(
                `stale-cart-revision: cart revision ${currentRevision} does not match expected ${options.expectedRevision}`
            );
        }
        return writeV2ToStorage(items, currentRevision);
    },

    /**
     * Add or update a single cart line. Reads the current cart, modifies or
     * appends the line, and writes back. The uid parameter is accepted for
     * future Firestore namespacing; the mock provider persists to localStorage
     * regardless of uid.
     */
    async addOrUpdateCartLine(productId, line) {
        await delay();
        const current = await this.loadCartItems();
        const existingIndex = current.findIndex((item) => item.id === productId);
        if (existingIndex >= 0) {
            current[existingIndex] = {
                ...current[existingIndex],
                ...line,
                id: productId,
                updatedAt: Date.now(),
            };
        } else {
            current.push({
                ...line,
                id: productId,
                productId: productId,
                source: 'catalog',
                addedAt: Date.now(),
                updatedAt: Date.now(),
            });
        }
        return this.saveCartItems(current);
    },

    /**
     * Remove a single cart line by product id.
     */
    async removeCartLine(productId) {
        await delay();
        const current = await this.loadCartItems();
        return this.saveCartItems(current.filter((item) => item.id !== productId));
    },

    /**
     * Clear all cart lines.
     */
    async clearCartLines() {
        await delay();
        return this.saveCartItems([]);
    },

    /**
     * Subscribe to cart changes for a uid.
     *
     * Mock implementation: invokes the callback once immediately with an empty
     * array and returns a no-op unsubscribe. Keeps the same (uid, callback)
     * signature as the Firestore provider so CartContext can wire it without
     * provider-specific branches.
     */
    subscribeToCart(uid, callback) {
        // Backward-compatible: support both subscribeToCart(callback) and
        // subscribeToCart(uid, callback). The Firestore provider always uses
        // the two-argument form.
        if (typeof uid === 'function' && callback === undefined) {
            callback = uid;
            uid = null;
        }
        if (typeof callback === 'function') {
            callback([]);
        }
        return () => {};
    },

    /**
     * Read cart metadata (including revision) from localStorage v2.
     * Mock implementation ignores UID isolation since it runs in-process.
     */
    async getCartMetadata(_uid) {
        await delay();
        const current = readV2Metadata();
        if (!current) return null;
        return { revision: current.revision ?? 0, itemCount: current.items?.length ?? 0 };
    },
};
