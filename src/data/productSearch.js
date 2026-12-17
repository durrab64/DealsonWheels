/**
 * Product search utility.
 *
 * Searches the canonical product catalog by name, description, category,
 * and child category. Returns product-level results with stable IDs.
 *
 * This is a pure function with no side effects, suitable for testing.
 */

import { products } from './catalog/products.js';
import { categories } from './categories.jsx';

const getChildCategory = (type, childId) =>
  categories[type]?.items?.find(item => item.id === childId);

const getCategory = (type) => categories[type];

/**
 * Search products by query string.
 *
 * @param {string} query - Search query (case-insensitive, trimmed)
 * @param {number|{ limit?: number, managedProducts?: Array<object> }} [options]
 *   Either a numeric limit (backwards compatible) or an options object with
 *   `limit` and Firestore-managed products (CP12). Without a limit every
 *   matching product is returned; the navbar dropdown passes its own small
 *   limit and the full results page paginates.
 * @returns {Array<object>} Search results with product and category info
 */
export const searchProducts = (query, options = {}) => {
  const { limit, managedProducts } =
    typeof options === 'number'
      ? { limit: options, managedProducts: [] }
      : {
          limit: Number.isInteger(options?.limit) && options.limit > 0 ? options.limit : Infinity,
          managedProducts: options?.managedProducts ?? [],
        };

  const lowerQuery = (query || '').toLowerCase().trim();

  if (!lowerQuery) {
    return [];
  }

  const results = [];
  const seenIds = new Set();

  const consider = (product) => {
    if (seenIds.has(product.id)) return;
    seenIds.add(product.id);
    results.push(product);
  };

  products.forEach((product) => {
    const childItem = getChildCategory(product.categoryId, product.childId);
    const categoryData = getCategory(product.categoryId);

    const searchableFields = [
      product.name,
      product.description,
      product.categoryId,
      product.childId,
      categoryData?.title,
      childItem?.name,
      childItem?.description,
    ].filter(Boolean).map(f => String(f).toLowerCase());

    const matches = searchableFields.some(field => field.includes(lowerQuery));

    if (matches) {
      consider({
        id: product.id,
        name: product.name,
        description: product.description,
        image: product.image,
        price: product.priceMinor,
        currency: product.currency,
        categoryType: product.categoryId,
        categoryTitle: categoryData?.title || product.categoryId,
        childId: product.childId,
        childName: childItem?.name || product.childId,
        isProduct: true,
      });
    }
  });

  // Firestore-managed products (CP12). Already normalized by the managed
  // provider; ID collisions with static products are skipped via seenIds.
  managedProducts.forEach((product) => {
    if (!product || typeof product.id !== 'string') return;
    const childItem = getChildCategory(product.categoryId, product.childId);
    const categoryData = getCategory(product.categoryId);

    const searchableFields = [
      product.name,
      product.description,
      product.categoryId,
      product.childId,
      categoryData?.title,
      childItem?.name,
      childItem?.description,
    ].filter(Boolean).map(f => String(f).toLowerCase());

    const matches = searchableFields.some(field => field.includes(lowerQuery));

    if (matches) {
      consider({
        id: product.id,
        name: product.name,
        description: product.description,
        image: product.image,
        price: product.priceMinor,
        currency: product.currency,
        categoryType: product.categoryId,
        categoryTitle: categoryData?.title || product.categoryId,
        childId: product.childId,
        childName: childItem?.name || product.childId,
        isProduct: true,
        managed: true,
      });
    }
  });

  return results.slice(0, limit);
};

export default searchProducts;
