/**
 * Static catalog data provider.
 *
 * Implements the catalog provider contract using the authored categories in
 * `categories.jsx` and the canonical product records in
 * `src/data/catalog/products.js`. Product identities and PKR prices are
 * authored data; this provider does not generate positional identifiers or
 * floating-point prices.
 *
 * Legacy positional ids are accepted only through the explicit alias map.
 *
 * Provider contract:
 *   getCategoryEntries(): Array<[string, object]>
 *   getCategory(type: string): object | undefined
 *   getChildCategory(type: string, childId: string): object | undefined
 *   getGeneratedProducts(type: string, childId: string): Array<object>
 *   resolveProductId(type: string, childId: string, productId: string): object | null
 *   getProductDetail(type: string, childId: string, productId: string): object | null
 */

import { categories } from '../../categories.jsx';
import { products, productsById } from '../../catalog/products.js';
import { legacyProductIdAliases } from '../../catalog/legacyProductIds.js';
import { createMoney } from '../../money.js';

const PLACEHOLDER_SPECIFICATIONS = Object.freeze({
    'Material': 'Premium Carbon Fiber',
    'Compatibility': 'Universal Fit',
    'Finish': 'Matte Black',
    'Installation': 'Plug & Play',
    'Warranty': '1 Year Manufacturer',
    'Origin': 'Made in USA'
});

const PLACEHOLDER_FEATURES = Object.freeze([
    'High-quality construction for durability',
    'Easy installation with included hardware',
    'Sleek design that complements any vehicle',
    'Weather-resistant materials',
    'Professional-grade performance',
    'Backed by manufacturer warranty'
]);

const asSummary = (product, childItem) => ({
    id: product.id,
    name: product.name,
    description: product.description,
    image: product.image,
    icon: childItem.icon,
    originalPrice: createMoney(product.originalPriceMinor, product.currency),
    price: createMoney(product.priceMinor, product.currency),
    discount: product.discountPercent,
    rating: product.rating,
    reviewCount: product.reviewCount
});

/**
 * Return `[type, category]` pairs in authored order.
 * @returns {Array<[string, object]>}
 */
const getCategoryEntries = () => Object.entries(categories);

/**
 * Return a top-level category by its route key.
 * @param {string} type
 * @returns {object | undefined}
 */
const getCategory = (type) => categories[type];

/**
 * Return a child category by top-level key and child id.
 * @param {string} type
 * @param {string} childId
 * @returns {object | undefined}
 */
const getChildCategory = (type, childId) =>
    categories[type]?.items?.find(item => item.id === childId);

/**
 * Return the authored products for a child category in authored order.
 *
 * @param {string} type
 * @param {string} childId
 * @returns {Array<object>} Product summaries; empty if the child is unknown.
 */
const getGeneratedProducts = (type, childId) => {
    const childItem = getChildCategory(type, childId);
    if (!childItem) return [];

    return products
        .filter(
            (product) =>
                product.categoryId === type && product.childId === childId
        )
        .map((product) => asSummary(product, childItem));
};

/**
 * Resolve a canonical product id or an explicitly mapped legacy alias.
 *
 * The resolved product must belong to the requested category and child. No
 * unknown id is ever mapped to an unrelated product.
 *
 * @param {string} type
 * @param {string} childId
 * @param {string} productId
 * @returns {{ productId: string, canonical: boolean, legacyAlias: boolean } | null}
 */
const resolveProductId = (type, childId, productId) => {
    const childItem = getChildCategory(type, childId);
    if (!childItem) return null;
    if (typeof productId !== 'string' || productId.length === 0) return null;

    const direct = productsById[productId];
    if (
        direct &&
        direct.categoryId === type &&
        direct.childId === childId
    ) {
        return {
            productId: direct.id,
            canonical: true,
            legacyAlias: false
        };
    }

    const canonicalId = legacyProductIdAliases[productId];
    if (!canonicalId) return null;

    const aliased = productsById[canonicalId];
    if (
        !aliased ||
        aliased.categoryId !== type ||
        aliased.childId !== childId
    ) {
        return null;
    }

    return {
        productId: aliased.id,
        canonical: false,
        legacyAlias: true
    };
};

/**
 * Resolve the actual product detail for the requested canonical or legacy id.
 *
 * Unknown, malformed, or cross-category ids return null. There is no
 * placeholder fallback to the first product or the child category.
 *
 * @param {string} type
 * @param {string} childId
 * @param {string} productId
 * @returns {object | null}
 */
const getProductDetail = (type, childId, productId) => {
    const categoryData = getCategory(type);
    const childItem = getChildCategory(type, childId);
    if (!categoryData || !childItem) return null;

    const resolved = resolveProductId(type, childId, productId);
    if (!resolved) return null;

    const product = productsById[resolved.productId];
    if (!product) return null;

    return {
        id: product.id,
        name: product.name,
        description: product.description,
        price: createMoney(product.priceMinor, product.currency),
        originalPrice: createMoney(product.originalPriceMinor, product.currency),
        discount: product.discountPercent,
        rating: product.rating,
        reviews: product.reviewCount,
        reviewCount: product.reviewCount,
        image: product.image,
        categoryTitle: categoryData.title,
        childName: childItem.name,
        specifications: PLACEHOLDER_SPECIFICATIONS,
        features: PLACEHOLDER_FEATURES
    };
};

export const catalogProvider = {
    getCategoryEntries,
    getCategory,
    getChildCategory,
    getGeneratedProducts,
    resolveProductId,
    getProductDetail,
};
