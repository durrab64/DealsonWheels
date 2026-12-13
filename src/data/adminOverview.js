/**
 * Admin order overview loader (P3-CP8.2).
 *
 * Uses read-time Firestore aggregation queries (`getCountFromServer`) over the
 * existing `orders` collection. Nothing is persisted and no order is mutated.
 * The signed-in admin's own credentials are used, so the existing Security
 * Rules (orders readable by owner or admin) govern every query.
 *
 * These are counts of records currently available to the query - not a
 * lifetime financial report.
 */

import { ORDER_STATUSES } from './orderStatus';
import { getFirestoreDb } from '../firebase/firestore.js';

/**
 * Load the overview counts.
 *
 * @returns {Promise<{
 *   total: number,
 *   statusCounts: Record<string, number>,
 *   pending: number,
 *   deliveredTotal: number,
 *   deliveredCod: number,
 *   deliveredCodCollected: number,
 *   deliveredCodUnpaid: number,
 *   deliveredCodUnclassified: number,
 *   deliveredNonCodOrUnattributed: number,
 *   unclassified: number,
 * }>}
 * @throws when any aggregation fails (callers must show an error, never 0)
 */
export const loadOrderOverview = async () => {
    const db = await getFirestoreDb();
    const { collection, query, where, getCountFromServer } = await import(
        'firebase/firestore'
    );

    const orders = collection(db, 'orders');
    const count = async (q) => (await getCountFromServer(q)).data().count;

    const total = await count(orders);

    // One count per canonical lifecycle status (all 11, never omitted).
    const statusEntries = await Promise.all(
        ORDER_STATUSES.map(async (status) => [
            status,
            await count(query(orders, where('status', '==', status))),
        ])
    );
    const statusCounts = Object.fromEntries(statusEntries);

    // Delivered COD breakdown.
    //
    // COD metrics include ONLY orders explicitly marked `paymentMethod ==
    // 'cod'`. A missing or unrecognized paymentMethod is never assumed to be
    // COD, and a missing/unrecognized paymentStatus on a COD order is neither
    // unpaid nor collected - it is reported as unclassified.
    const deliveredTotal = statusCounts.delivered ?? 0;
    const [deliveredCod, deliveredCodCollected, deliveredCodUnpaid] =
        await Promise.all([
            count(
                query(
                    orders,
                    where('status', '==', 'delivered'),
                    where('paymentMethod', '==', 'cod')
                )
            ),
            count(
                query(
                    orders,
                    where('status', '==', 'delivered'),
                    where('paymentMethod', '==', 'cod'),
                    where('paymentStatus', '==', 'collected')
                )
            ),
            count(
                query(
                    orders,
                    where('status', '==', 'delivered'),
                    where('paymentMethod', '==', 'cod'),
                    where('paymentStatus', '==', 'unpaid')
                )
            ),
        ]);

    const deliveredCodUnclassified = Math.max(
        0,
        deliveredCod - deliveredCodCollected - deliveredCodUnpaid
    );
    // Includes BOTH explicit non-COD and missing/unrecognized payment methods.
    const deliveredNonCodOrUnattributed = Math.max(
        0,
        deliveredTotal - deliveredCod
    );
    const classified = Object.values(statusCounts).reduce((sum, n) => sum + n, 0);
    const unclassified = Math.max(0, total - classified);

    return {
        total,
        statusCounts,
        pending: statusCounts.pending ?? 0,
        deliveredTotal,
        deliveredCod,
        deliveredCodCollected,
        deliveredCodUnpaid,
        deliveredCodUnclassified,
        deliveredNonCodOrUnattributed,
        unclassified,
    };
};

export default loadOrderOverview;
