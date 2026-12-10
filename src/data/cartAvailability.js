/**
 * Cart availability helpers (CP13).
 *
 * The trusted server-side order creation Function resolves products against
 * the static server catalog only. Managed Firestore products therefore cannot
 * be purchased: the server would reject them as unknown products. These
 * helpers keep such entries visible (never silently deleted) while preventing
 * them from being treated as purchasable.
 */

import { productsById } from './catalog/products.js';

export const UNAVAILABLE_MANAGED_MESSAGE =
    'Purchasing is temporarily unavailable for this product.';

/**
 * Whether a cart entry is known to be unpurchasable.
 *
 * - Explicitly managed products are unavailable.
 * - Resolved catalog entries whose product ID is not in the canonical static
 *   catalog are unavailable (defensive: covers entries stored before the
 *   `managed` flag existed).
 * - Legacy/unresolved entries keep their existing handling (not classified
 *   here).
 *
 * @param {object} item Cart line
 * @returns {boolean}
 */
export const isCartItemUnavailable = (item) => {
    if (!item || typeof item !== 'object') return false;
    if (item.managed === true) return true;
    if (item.source === 'legacy') return false;
    const productId =
        typeof item.productId === 'string' && item.productId
            ? item.productId
            : typeof item.id === 'string'
              ? item.id
              : null;
    if (!productId) return false;
    return !productsById[productId];
};

/**
 * Split cart lines into purchasable and unavailable groups, preserving order
 * and never dropping entries.
 *
 * @param {Array<object>} items
 * @returns {{ available: Array<object>, unavailable: Array<object> }}
 */
export const partitionCartItems = (items) => {
    const available = [];
    const unavailable = [];
    for (const item of Array.isArray(items) ? items : []) {
        (isCartItemUnavailable(item) ? unavailable : available).push(item);
    }
    return { available, unavailable };
};
