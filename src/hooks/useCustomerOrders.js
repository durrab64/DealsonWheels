/**
 * Live subscription to the signed-in customer's own orders (P3-CP7).
 *
 * Uses `onSnapshot` on the authorized query
 * `where(customerUid == uid) + orderBy(createdAt desc)`, backed by the
 * existing composite index. The listener is torn down on logout or unmount.
 *
 * Account isolation (P3-CP7.2 / M1): stored data is tagged with the UID it was
 * loaded for and is only exposed when that UID still matches the authenticated
 * UID. This is a render-time guard, not an effect, so a previous account's
 * orders can never be shown even for a single render after a switch.
 */

import { useEffect, useState } from 'react';
import { getFirestoreDb } from '../firebase/firestore.js';
import { authProvider } from '../data/compose.js';

export const useCustomerOrders = () => {
    const [uid, setUid] = useState(
        () => authProvider.getCurrentUser()?.uid || null
    );
    // UID-keyed state: { uid, orders, loading, error }
    const [data, setData] = useState(() => ({
        uid,
        orders: [],
        loading: Boolean(uid),
        error: null,
    }));

    // Track the authenticated customer.
    useEffect(() => {
        const unsubscribe = authProvider.onAuthStateChanged((user) => {
            setUid(user?.uid || null);
        });
        return unsubscribe;
    }, []);

    useEffect(() => {
        let cancelled = false;
        let unsubscribe = null;

        if (!uid) {
            return undefined;
        }

        (async () => {
            try {
                const db = await getFirestoreDb();
                const { collection, query, where, orderBy, onSnapshot } =
                    await import('firebase/firestore');
                const q = query(
                    collection(db, 'orders'),
                    where('customerUid', '==', uid),
                    orderBy('createdAt', 'desc')
                );
                const stop = onSnapshot(
                    q,
                    (snap) => {
                        if (cancelled) return;
                        setData({
                            uid,
                            orders: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
                            loading: false,
                            error: null,
                        });
                    },
                    (err) => {
                        if (cancelled) return;
                        setData({ uid, orders: [], loading: false, error: err });
                    }
                );
                if (cancelled) stop();
                else unsubscribe = stop;
            } catch (err) {
                if (!cancelled) {
                    setData({ uid, orders: [], loading: false, error: err });
                }
            }
        })();

        return () => {
            cancelled = true;
            if (unsubscribe) unsubscribe();
        };
    }, [uid]);

    // Only expose state that belongs to the CURRENT authenticated UID.
    const belongsToCurrentUid = data.uid === uid;

    return {
        orders: belongsToCurrentUid ? data.orders : [],
        loading: uid ? !belongsToCurrentUid || data.loading : false,
        error: belongsToCurrentUid ? data.error : null,
        uid,
    };
};

export default useCustomerOrders;
