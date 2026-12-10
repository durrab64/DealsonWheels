/**
 * Pure guest-to-customer cart merge logic.
 *
 * This function does not mutate its inputs and does not persist anything. It
 * produces a proposed merge result plus explicit conflict records for the
 * visible merge summary (CP5.2). Quantities that exceed the approved per-item
 * limit or available stock are preserved as overflow, never silently
 * discarded.
 *
 * No authoritative inventory exists in CP5.1, so stock validation is skipped
 * unless a `stockByProductId` map is explicitly supplied.
 */

export const MAX_QUANTITY_PER_ITEM = 99;

/**
 * Split a requested total quantity into the allowed quantity and the
 * preserved overflow.
 *
 * @param {number} requested
 * @param {number} maxQuantity
 * @returns {{ quantity: number, overflowQuantity: number }}
 */
const splitQuantity = (requested, maxQuantity = MAX_QUANTITY_PER_ITEM) => {
    if (
        typeof requested !== 'number' ||
        !Number.isFinite(requested) ||
        requested < 1
    ) {
        return { quantity: 0, overflowQuantity: 0 };
    }
    const total = Math.floor(requested);
    const quantity = Math.min(total, maxQuantity);
    return {
        quantity,
        overflowQuantity: Math.max(0, total - quantity),
    };
};

/**
 * Normalize a cart item into a merge-friendly shape without mutating it.
 */
const normalizeMergeItem = (item) => ({
    productId: item.productId || null,
    quantity:
        Number.isSafeInteger(item.quantity) && item.quantity > 0
            ? item.quantity
            : 1,
    source: item.source || 'legacy',
    priceStatus: item.priceStatus || 'unresolved',
    unitPrice: item.unitPrice || null,
    legacyPrice: item.legacyPrice || null,
    name: item.name || 'Item',
});

/**
 * Merge guest and customer cart lines.
 *
 * @param {object} params
 * @param {Array<object>} params.guestItems
 * @param {Array<object>} params.customerItems
 * @param {number} [params.maxQuantityPerItem=99]
 * @param {Map<string,number>|object|null} [params.stockByProductId]
 * @returns {{
 *   items: Array<object>,
 *   conflicts: Array<object>,
 *   summary: object
 * }}
 */
export const mergeCartLines = ({
    guestItems = [],
    customerItems = [],
    maxQuantityPerItem = MAX_QUANTITY_PER_ITEM,
    stockByProductId = null,
} = {}) => {
    if (!Array.isArray(guestItems) || !Array.isArray(customerItems)) {
        throw new TypeError('guestItems and customerItems must be arrays');
    }
    if (
        !Number.isSafeInteger(maxQuantityPerItem) ||
        maxQuantityPerItem < 1
    ) {
        throw new TypeError('maxQuantityPerItem must be a positive safe integer');
    }

    const stockLookup = stockByProductId instanceof Map
        ? stockByProductId
        : stockByProductId && typeof stockByProductId === 'object'
            ? new Map(Object.entries(stockByProductId))
            : new Map();

    // Keyed by product id; legacy/unresolved items get a unique synthetic key.
    const lines = new Map();

    const addLine = (origin, item) => {
        const normalized = normalizeMergeItem(item);
        const key =
            normalized.productId &&
            (normalized.productId.startsWith('parts-') ||
                normalized.productId.startsWith('__legacy__'))
                ? normalized.productId
                : `__legacy__${origin}__${Math.random().toString(36).slice(2, 11)}`;

        const existing = lines.get(key);
        if (!existing) {
            lines.set(key, {
                ...normalized,
                mergeKey: key,
                guestQuantity: origin === 'guest' ? normalized.quantity : 0,
                customerQuantity: origin === 'customer' ? normalized.quantity : 0,
                conflicts: [],
            });
            return;
        }

        if (origin === 'guest') {
            existing.guestQuantity += normalized.quantity;
        } else {
            existing.customerQuantity += normalized.quantity;
        }

        const requested = existing.guestQuantity + existing.customerQuantity;
        const { quantity, overflowQuantity } = splitQuantity(
            requested,
            maxQuantityPerItem
        );

        const conflicts = [...existing.conflicts];

        if (overflowQuantity > 0) {
            conflicts.push({
                type: 'quantity-limit',
                productId: existing.productId || key,
                guestQuantity: existing.guestQuantity,
                customerQuantity: existing.customerQuantity,
                requestedQuantity: requested,
                allowedQuantity: quantity,
                overflowQuantity,
            });
        }

        let availableQuantity = stockLookup.get(existing.productId || key);
        let stockAllowed = quantity;
        let stockOverflow = overflowQuantity;

        if (availableQuantity !== undefined && availableQuantity !== null) {
            stockAllowed = Math.min(quantity, availableQuantity);
            stockOverflow = Math.max(0, requested - availableQuantity);
            if (requested > availableQuantity) {
                conflicts.push({
                    type: 'insufficient-stock',
                    productId: existing.productId || key,
                    guestQuantity: existing.guestQuantity,
                    customerQuantity: existing.customerQuantity,
                    requestedQuantity: requested,
                    availableQuantity,
                    allowedQuantity: stockAllowed,
                    overflowQuantity: stockOverflow,
                });
            }
        }

        existing.quantity = stockAllowed;
        existing.overflowQuantity = stockOverflow;
        existing.conflicts = conflicts;
    };

    for (const item of guestItems) addLine('guest', item);
    for (const item of customerItems) addLine('customer', item);

    const items = [];
    const conflicts = [];

    for (const entry of lines.values()) {
        items.push({
            productId: entry.productId,
            source: entry.source,
            quantity: entry.quantity,
            overflowQuantity: entry.overflowQuantity,
            requestedQuantity:
                (entry.guestQuantity || 0) + (entry.customerQuantity || 0),
            priceStatus: entry.priceStatus,
            unitPrice: entry.unitPrice,
            legacyPrice: entry.legacyPrice,
            name: entry.name,
            conflicts: entry.conflicts,
        });
        conflicts.push(...entry.conflicts);
    }

    const summary = {
        guestLineCount: guestItems.length,
        customerLineCount: customerItems.length,
        mergedLineCount: items.length,
        conflictCount: conflicts.length,
        totalRequestedQuantity: items.reduce(
            (sum, item) => sum + (item.requestedQuantity || 0),
            0
        ),
        totalMergedQuantity: items.reduce(
            (sum, item) => sum + (item.quantity || 0),
            0
        ),
        totalOverflowQuantity: items.reduce(
            (sum, item) => sum + (item.overflowQuantity || 0),
            0
        ),
        hasConflicts: conflicts.length > 0,
    };

    return { items, conflicts, summary };
};
