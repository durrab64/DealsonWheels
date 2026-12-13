/**
 * Paginated customer order history (P3-CP9).
 *
 * Cursor-based pagination over the owner-scoped query
 * `where(customerUid == uid) + orderBy(createdAt desc)` with `limit` and
 * `startAfter(documentSnapshot)`. The UID always comes from the verified
 * signed-in user (passed by the caller), never from client input.
 *
 * Account isolation: state is tagged with the UID it was loaded for and is
 * only exposed while that UID matches. A late response from a previous
 * session is discarded through a request generation counter.
 */

import { useEffect, useRef, useState } from 'react';
import {
    getFirestore,
    collection,
    query,
    where,
    orderBy,
    limit,
    startAfter,
    getDocs,
} from 'firebase/firestore';
import { app } from '../firebase/config.js';

export const ORDER_HISTORY_PAGE_SIZE = 20;

const db = getFirestore(app);

const emptyState = {
    uid: null,
    orders: [],
    loading: false,
    error: null,
    page: 0,
    hasMore: false,
};

/**
 * @param {string | null} uid Verified signed-in customer UID
 */
export const useOrderHistory = (uid) => {
    const [state, setState] = useState(emptyState);
    // cursors[i] is the startAfter cursor for page i (null = first page).
    const cursorsRef = useRef([null]);
    // Cached page results so revisiting a page does not refetch.
    const cacheRef = useRef(new Map());
    // Monotonic request id: responses from an older uid/session are dropped.
    const requestRef = useRef(0);

    const loadPage = async (index) => {
        const requestId = ++requestRef.current;
        // Clear any previous identity's orders as part of starting the load:
        // state is never exposed for another UID, even mid-load.
        setState({ uid, orders: [], loading: true, error: null, page: index, hasMore: false });
        try {
            const constraints = [
                where('customerUid', '==', uid),
                orderBy('createdAt', 'desc'),
                limit(ORDER_HISTORY_PAGE_SIZE + 1),
            ];
            const cursor = cursorsRef.current[index];
            if (cursor) constraints.push(startAfter(cursor));

            const snap = await getDocs(query(collection(db, 'orders'), ...constraints));
            if (requestId !== requestRef.current) return;

            const docs = snap.docs.slice(0, ORDER_HISTORY_PAGE_SIZE);
            const hasMore = snap.docs.length > ORDER_HISTORY_PAGE_SIZE;
            const lastDoc = docs.length > 0 ? docs[docs.length - 1] : null;
            if (hasMore && lastDoc) cursorsRef.current[index + 1] = lastDoc;

            const orders = docs.map((d) => ({ id: d.id, ...d.data() }));
            cacheRef.current.set(index, { orders, hasMore });
            setState({
                uid,
                orders,
                loading: false,
                error: null,
                page: index,
                hasMore,
            });
        } catch (err) {
            if (requestId !== requestRef.current) return;
            setState({
                uid,
                orders: [],
                loading: false,
                error: err,
                page: index,
                hasMore: false,
            });
        }
    };

    useEffect(() => {
        cursorsRef.current = [null];
        cacheRef.current = new Map();
        // Invalidate anything still in flight for the previous identity.
        requestRef.current += 1;
        if (!uid) return undefined;
        loadPage(0);
        return () => {
            requestRef.current += 1;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [uid]);

    const goTo = (index) => {
        if (index < 0) return;
        const cached = cacheRef.current.get(index);
        if (cached) {
            setState({
                uid,
                orders: cached.orders,
                loading: false,
                error: null,
                page: index,
                hasMore: cached.hasMore,
            });
            return;
        }
        loadPage(index);
    };

    const belongsToCurrentUid = state.uid === uid;

    return {
        orders: belongsToCurrentUid ? state.orders : [],
        loading: uid ? !belongsToCurrentUid || state.loading : false,
        error: belongsToCurrentUid ? state.error : null,
        page: belongsToCurrentUid ? state.page : 0,
        hasMore: belongsToCurrentUid ? state.hasMore : false,
        next: () => {
            if (belongsToCurrentUid && state.hasMore && !state.loading) {
                goTo(state.page + 1);
            }
        },
        previous: () => {
            if (belongsToCurrentUid && state.page > 0 && !state.loading) {
                goTo(state.page - 1);
            }
        },
    };
};

export default useOrderHistory;
