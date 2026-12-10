/**
 * Read-only catalog access for the parts store.
 *
 * The authored data in `categories.jsx` remains the source of truth. This
 * repository delegates to a catalog provider (selected in `compose.js`) so
 * that a future backing implementation can be substituted without rewriting
 * page components. The public API and behavior are unchanged from the
 * previous inline implementation, with the addition of stable product id
 * resolution through `resolveProductId`.
 *
 * No new catalog, price, rating, image or identifier is introduced here.
 */

import { catalogProvider } from './compose.js';

/**
 * Return `[type, category]` pairs in authored order.
 * @returns {Array<[string, object]>}
 */
export const getCategoryEntries = () => catalogProvider.getCategoryEntries();

/**
 * Return a top-level category by its route key.
 * @param {string} type
 * @returns {object | undefined}
 */
export const getCategory = (type) => catalogProvider.getCategory(type);

/**
 * Return a child category by top-level key and child id.
 * @param {string} type
 * @param {string} childId
 * @returns {object | undefined}
 */
export const getChildCategory = (type, childId) =>
    catalogProvider.getChildCategory(type, childId);

/**
 * Return the authored products for a child category.
 * @param {string} type
 * @param {string} childId
 * @returns {Array<object>}
 */
export const getGeneratedProducts = (type, childId) =>
    catalogProvider.getGeneratedProducts(type, childId);

/**
 * Resolve a canonical product id or explicitly mapped legacy alias for a
 * child category. Returns null for unknown, malformed, or cross-category ids.
 * @param {string} type
 * @param {string} childId
 * @param {string} productId
 * @returns {{ productId: string, canonical: boolean, legacyAlias: boolean } | null}
 */
export const resolveProductId = (type, childId, productId) =>
    catalogProvider.resolveProductId(type, childId, productId);

/**
 * Return the resolved product detail for a canonical or legacy alias, or null
 * when the id cannot be resolved safely.
 * @param {string} type
 * @param {string} childId
 * @param {string} productId
 * @returns {object | null}
 */
export const getProductDetail = (type, childId, productId) =>
    catalogProvider.getProductDetail(type, childId, productId);
