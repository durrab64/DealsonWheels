/**
 * Managed products provider (Firestore-backed admin catalog, CP11/CP12).
 *
 * Reads admin-managed products from the Firestore `products` collection and
 * normalizes them into the same customer-facing summary shape used by the
 * static catalog provider. Static products remain the primary source; this
 * provider only supplies products that do NOT collide with a static ID.
 *
 * Failure policy: a Firestore read failure yields an empty managed list plus
 * an error signal. The static catalog always remains available.
 */

import { getFirestoreDb } from '../../../firebase/firestore.js';
import { createMoney } from '../../money.js';

const PRODUCTS_COL = 'products';

/**
 * Normalize a managed Firestore product document into a customer summary.
 * Returns null for documents that cannot be safely displayed.
 *
 * @param {string} docId Firestore document ID
 * @param {object} data Raw document data
 * @returns {object | null}
 */
export const normalizeManagedProduct = (docId, data) => {
    if (!docId || typeof docId !== 'string') return null;
    if (!data || typeof data !== 'object') return null;

    const name = typeof data.name === 'string' ? data.name.trim() : '';
    if (!name) return null;

    const categoryId =
        typeof data.categoryId === 'string' ? data.categoryId : '';
    const childId = typeof data.childId === 'string' ? data.childId : '';
    if (!categoryId || !childId) return null;

    const priceMinor = data.priceMinor;
    if (!Number.isSafeInteger(priceMinor) || priceMinor < 0) return null;

    const currency = data.currency || 'PKR';
    if (currency !== 'PKR') return null;

    return {
        id: docId,
        categoryId,
        childId,
        name,
        description:
            typeof data.description === 'string' ? data.description : '',
        image: typeof data.image === 'string' && data.image ? data.image : '',
        currency: 'PKR',
        originalPriceMinor:
            Number.isSafeInteger(data.originalPriceMinor) &&
            data.originalPriceMinor >= priceMinor
                ? data.originalPriceMinor
                : priceMinor,
        priceMinor,
        discountPercent: 0,
        rating: null,
        reviewCount: null,
        managed: true,
    };
};

// Session-level cache: all customer-facing consumers share one Firestore
// read instead of opening a listener per component. Admin mutations call
// invalidateManagedProductsCache() so the next customer view re-reads.
let managedProductsPromise = null;

/**
 * Drop the cached managed product list (call after admin mutations).
 */
export const invalidateManagedProductsCache = () => {
    managedProductsPromise = null;
};

/**
 * Fetch all managed products from Firestore (cached per session).
 *
 * @param {object} [options]
 * @param {number} [options.limit] Optional maximum number of products
 * @returns {Promise<{ products: Array<object>, error: Error | null }>}
 *   `error` is non-null when Firestore could not be read. `products` is
 *   always an array (possibly empty).
 */
export const getManagedProducts = async ({ limit = 200 } = {}) => {
    if (managedProductsPromise) return managedProductsPromise;
    managedProductsPromise = fetchManagedProducts(limit);
    // Do not cache failures forever: allow a retry on next call.
    managedProductsPromise.then(({ error }) => {
        if (error) managedProductsPromise = null;
    });
    return managedProductsPromise;
};

const fetchManagedProducts = async (limit) => {
    // In unit tests without the Firestore emulator, do not attempt a network
    // read against a placeholder Firebase project. Emulator-backed suites set
    // VITE_FIRESTORE_EMULATOR_HOST explicitly and are not affected.
    if (
        import.meta.env.MODE === 'test' &&
        !import.meta.env.VITE_FIRESTORE_EMULATOR_HOST
    ) {
        return { products: [], error: null };
    }
    try {
        const db = await getFirestoreDb();
        const { collection, getDocs, limit: limitFn, query } = await import(
            'firebase/firestore'
        );
        const snap = await getDocs(
            query(collection(db, PRODUCTS_COL), limitFn(limit))
        );
        const products = snap.docs
            .map((doc) => normalizeManagedProduct(doc.id, doc.data()))
            .filter(Boolean);
        return { products, error: null };
    } catch (error) {
        return { products: [], error };
    }
};

/**
 * Fetch a single managed product by ID. Returns null when the document is
 * missing, invalid, or Firestore is unavailable.
 *
 * @param {string} productId
 * @returns {Promise<object | null>}
 */
export const getManagedProductById = async (productId) => {
    if (typeof productId !== 'string' || !productId) return null;
    try {
        const db = await getFirestoreDb();
        const { doc, getDoc } = await import('firebase/firestore');
        const snap = await getDoc(doc(db, PRODUCTS_COL, productId));
        if (!snap.exists()) return null;
        return normalizeManagedProduct(snap.id, snap.data());
    } catch {
        return null;
    }
};

/**
 * Convert a normalized managed product to the customer-facing summary shape
 * produced by the static catalog provider (asSummary).
 *
 * @param {object} product Normalized managed product
 * @param {object} [childItem] Optional child category record
 * @returns {object}
 */
export const toCustomerSummary = (product, childItem) => ({
    id: product.id,
    name: product.name,
    description: product.description,
    image: product.image,
    icon: childItem?.icon,
    originalPrice: createMoney(product.originalPriceMinor, product.currency),
    price: createMoney(product.priceMinor, product.currency),
    discount: product.discountPercent,
    rating: null,
    reviewCount: null,
    managed: true,
});
