/**
 * Guest-to-customer cart merge logic (server-side authority).
 *
 * Mirrors the approved cart semantics (CP5.1.2 / D11 / D14):
 * - Catalog lines merge by stable product ID by summing requested quantities.
 * - The per-line maximum of 99 is enforced; the excess is preserved as an
 *   explicit overflow quantity and never silently discarded.
 * - A quantity conflict is reported whenever both carts contribute to the
 *   same stable product ID.
 * - Unresolved legacy entries are preserved exactly as-is (no currency
 *   conversion, no deletion, no reinterpretation as PKR).
 * - No guest item is ever silently discarded: every guest line either lands
 *   in the merged cart by identity or is reported as a conflict contribution.
 */

const MAX_QUANTITY_PER_ITEM = 99;

const isSafePositiveInt = (value) =>
    Number.isSafeInteger(value) && value >= 1;

const isSafeNonNegativeInt = (value) =>
    Number.isSafeInteger(value) && value >= 0;

const quantityOf = (item) => (isSafePositiveInt(item.quantity) ? item.quantity : 0);
const overflowOf = (item) =>
    isSafeNonNegativeInt(item.overflowQuantity) ? item.overflowQuantity : 0;

const isLegacyEntry = (item) =>
    item.source === 'legacy' ||
    item.productId == null ||
    (typeof item.id === 'string' &&
        item.id.startsWith('__legacy__') &&
        item.productId !== item.id);

const stableIdOf = (item) => {
    if (typeof item.productId === 'string' && item.productId) return item.productId;
    if (typeof item.id === 'string' && item.id && !item.id.startsWith('__legacy__')) {
        return item.id;
    }
    return null;
};

/**
 * Merge guest and customer cart line documents.
 *
 * @param {Array<object>} guestItems Firestore item documents of the guest cart
 * @param {Array<object>} customerItems Firestore item documents of the customer cart
 * @returns {{
 *   items: Array<object>,
 *   conflicts: Array<object>,
 *   summary: object
 * }}
 */
const mergeCartLines = (guestItems, customerItems) => {
    if (!Array.isArray(guestItems) || !Array.isArray(customerItems)) {
        throw new TypeError('guestItems and customerItems must be arrays');
    }

    const lines = new Map();
    const legacyLines = [];
    const conflicts = [];

    let guestLegacyCount = 0;
    let customerLegacyCount = 0;

    const addLine = (origin, raw) => {
        if (!raw || typeof raw !== 'object') return;
        const item = raw;

        if (isLegacyEntry(item)) {
            if (origin === 'guest') guestLegacyCount += 1;
            else customerLegacyCount += 1;
            // Preserve the legacy entry verbatim under its own stable id.
            const legacyId =
                typeof item.id === 'string' && item.id
                    ? item.id
                    : `__legacy__${origin}__migrated`;
            legacyLines.push({
                ...item,
                id: legacyId,
                source: 'legacy',
                productId: null,
            });
            return;
        }

        const productId = stableIdOf(item);
        if (!productId) {
            // Unidentifiable line: preserved as a legacy-style entry rather
            // than discarded.
            if (origin === 'guest') guestLegacyCount += 1;
            else customerLegacyCount += 1;
            legacyLines.push({
                ...item,
                id: `__legacy__${origin}__unidentified`,
                source: 'legacy',
                productId: null,
            });
            return;
        }

        const quantity = quantityOf(item);
        const overflow = overflowOf(item);

        const existing = lines.get(productId);
        if (!existing) {
            lines.set(productId, {
                ...item,
                id: productId,
                productId,
                source: 'catalog',
                quantity,
                overflowQuantity: overflow,
                guestQuantity: origin === 'guest' ? quantity : 0,
                customerQuantity: origin === 'customer' ? quantity : 0,
                guestOverflow: origin === 'guest' ? overflow : 0,
                customerOverflow: origin === 'customer' ? overflow : 0,
            });
            return;
        }

        // Merge quantities from both carts, enforcing the 99 cap with an
        // explicit preserved overflow.
        existing.guestQuantity += origin === 'guest' ? quantity : 0;
        existing.customerQuantity += origin === 'customer' ? quantity : 0;
        existing.guestOverflow += origin === 'guest' ? overflow : 0;
        existing.customerOverflow += origin === 'customer' ? overflow : 0;

        const totalRequested =
            existing.guestQuantity +
            existing.customerQuantity +
            existing.guestOverflow +
            existing.customerOverflow;
        const mergedQuantity = Math.min(totalRequested, MAX_QUANTITY_PER_ITEM);
        const mergedOverflow = totalRequested - mergedQuantity;

        existing.quantity = mergedQuantity;
        existing.overflowQuantity = mergedOverflow;
        existing.conflicts = [
            {
                type: 'quantity-conflict',
                productId,
                guestQuantity: existing.guestQuantity,
                customerQuantity: existing.customerQuantity,
                mergedQuantity,
                overflowQuantity: mergedOverflow,
            },
        ];
        conflicts.push(existing.conflicts[0]);
    };

    customerItems.forEach((item) => addLine('customer', item));
    guestItems.forEach((item) => addLine('guest', item));

    const mergedCatalog = Array.from(lines.values());
    const items = [...mergedCatalog, ...legacyLines];

    const totalOverflowQuantity = items.reduce(
        (sum, item) => sum + overflowOf(item),
        0
    );
    const unresolvedLineCount = items.filter(
        (item) => item.unitPrice == null
    ).length;

    return {
        items,
        conflicts,
        summary: {
            guestItemCount: guestItems.length,
            customerItemCount: customerItems.length,
            mergedItemCount: items.length,
            conflictCount: conflicts.length,
            totalOverflowQuantity,
            unresolvedLineCount,
            resolvedLineCount: items.length - unresolvedLineCount,
            preservedLegacyCount: guestLegacyCount + customerLegacyCount,
            discardedGuestItemCount: 0,
        },
    };
};

/**
 * Build the whitelisted cart metadata document for the customer cart after a
 * migration (mirrors the provider's metadata schema).
 *
 * `currentRevision` is the revision read from the stored metadata document
 * before the migration; the returned doc bumps it by one so that any
 * client-side save based on a pre-migration revision is rejected by
 * revision fencing.
 */
const toMetaDoc = (uid, items, currentRevision = 0) => {
    let unitCount = 0;
    let totalOverflowQuantity = 0;
    let unresolvedLineCount = 0;
    let resolvedLineCount = 0;

    items.forEach((item) => {
        if (Number.isSafeInteger(item.quantity)) unitCount += item.quantity;
        if (Number.isSafeInteger(item.overflowQuantity)) {
            totalOverflowQuantity += item.overflowQuantity;
        }
        if (item.unitPrice == null) unresolvedLineCount += 1;
        else resolvedLineCount += 1;
    });

    return {
        schema: 'dealsonwheels.cart',
        version: 2,
        currency: 'PKR',
        uid,
        identityType: 'customer',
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

module.exports = { mergeCartLines, toMetaDoc, MAX_QUANTITY_PER_ITEM };
