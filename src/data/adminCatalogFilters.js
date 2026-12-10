/**
 * Pure filtering and pagination helpers for the admin catalog (CP13).
 */

export const ADMIN_PAGE_SIZE = 10;

/**
 * Case-insensitive, whitespace-tolerant product filter.
 * Matches product ID, name, category and child category.
 *
 * @param {Array<object>} products
 * @param {string} query
 * @returns {Array<object>}
 */
export const filterAdminProducts = (products, query) => {
    const list = Array.isArray(products) ? products : [];
    const q = String(query || '').toLowerCase().trim();
    if (!q) return list;
    return list.filter((product) =>
        [product?.id, product?.name, product?.categoryId, product?.childId]
            .filter(Boolean)
            .some((field) => String(field).toLowerCase().includes(q))
    );
};

/**
 * Slice items into a single page. The page is clamped into range, so a stale
 * page number never yields an empty view of a non-empty result set.
 *
 * @param {Array<object>} items
 * @param {number} page 1-based page number
 * @param {number} [pageSize]
 * @returns {{ items: Array<object>, page: number, totalPages: number, totalItems: number }}
 */
export const paginate = (items, page, pageSize = ADMIN_PAGE_SIZE) => {
    const list = Array.isArray(items) ? items : [];
    const size = Number.isInteger(pageSize) && pageSize > 0 ? pageSize : ADMIN_PAGE_SIZE;
    const totalItems = list.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / size));
    const requested = Number.isInteger(page) && page > 0 ? page : 1;
    const safePage = Math.min(requested, totalPages);
    const start = (safePage - 1) * size;
    return {
        items: list.slice(start, start + size),
        page: safePage,
        totalPages,
        totalItems,
    };
};
