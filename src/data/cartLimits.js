/**
 * Cart quantity limits.
 *
 * The limit is a cart rule, not a stock guarantee. A requested quantity above
 * the limit is split into an allowed quantity plus an explicit overflow that
 * must be resolved by the user. It is never silently discarded.
 */

export const MAX_QUANTITY_PER_ITEM = 99;

/**
 * Split a requested total quantity into the allowed cart quantity and the
 * preserved overflow.
 *
 * @param {number} requested
 * @param {number} maxQuantity
 * @returns {{ quantity: number, overflowQuantity: number }}
 */
export const splitQuantity = (requested, maxQuantity = MAX_QUANTITY_PER_ITEM) => {
    if (
        typeof requested !== 'number' ||
        !Number.isFinite(requested) ||
        requested < 1
    ) {
        return { quantity: 0, overflowQuantity: 0 };
    }
    if (!Number.isSafeInteger(maxQuantity) || maxQuantity < 1) {
        throw new TypeError('maxQuantity must be a positive safe integer');
    }

    const total = Math.floor(requested);
    const quantity = Math.min(total, maxQuantity);
    return {
        quantity,
        overflowQuantity: total - quantity,
    };
};

/**
 * Combine an item's allowed quantity and any preserved overflow back into the
 * total quantity the user requested.
 */
export const totalRequestedQuantity = (item) =>
    (Number.isSafeInteger(item?.quantity) ? item.quantity : 0) +
    (Number.isSafeInteger(item?.overflowQuantity) ? item.overflowQuantity : 0);
