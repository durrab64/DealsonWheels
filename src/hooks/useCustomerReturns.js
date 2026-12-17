/**
 * Customer return cases, refund records and their append-only histories
 * (P3-CP6.1.2).
 *
 * Owner-scoped reads only: the case query filters on the verified UID and
 * Firestore Rules enforce ownership (case history and refund history are
 * readable by the case owner). State is tagged with the UID it was loaded for
 * and exposed only while that UID matches, so an account switch never shows
 * the previous customer's data.
 *
 * Read cost: for N cases, 1 case query + N case-history queries + N refund
 * reads + (refunds) N refund-history queries. Bounded by the customer's own
 * cases; no collection scans, polling or unrelated order reads.
 */

import { useEffect, useState } from 'react';
import { getFirestore, collection, query, where, getDocs, doc, getDoc } from 'firebase/firestore';
import { app } from '../firebase/config.js';

const db = getFirestore(app);

const initialState = {
    uid: null,
    cases: [],
    refundsByCase: {},
    caseHistoryByCase: {},
    refundHistoryByCase: {},
    historyErrors: {},
    loading: false,
    error: null,
};

export const useCustomerReturns = (uid) => {
    const [data, setData] = useState(initialState);
    const [reloadToken, setReloadToken] = useState(0);

    useEffect(() => {
        let cancelled = false;
        if (!uid) return undefined;

        (async () => {
            try {
                const snap = await getDocs(
                    query(collection(db, 'returnRequests'), where('customerUid', '==', uid))
                );
                const cases = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

                const refundsByCase = {};
                const caseHistoryByCase = {};
                const refundHistoryByCase = {};
                const historyErrors = {};

                await Promise.all(
                    cases.map(async (returnCase) => {
                        // Case history (append-only, owner-readable).
                        try {
                            const historySnap = await getDocs(
                                collection(db, 'returnRequests', returnCase.id, 'history')
                            );
                            caseHistoryByCase[returnCase.id] = historySnap.docs.map((d) => ({
                                id: d.id,
                                ...d.data(),
                            }));
                        } catch (err) {
                            historyErrors[returnCase.id] =
                                err.message || 'Return history unavailable';
                        }

                        // Current refund record and its history.
                        try {
                            const refundSnap = await getDoc(
                                doc(db, 'returnRequests', returnCase.id, 'refunds', returnCase.id)
                            );
                            if (refundSnap.exists()) {
                                refundsByCase[returnCase.id] = refundSnap.data();
                                const refundHistorySnap = await getDocs(
                                    collection(
                                        db,
                                        'returnRequests',
                                        returnCase.id,
                                        'refunds',
                                        returnCase.id,
                                        'history'
                                    )
                                );
                                refundHistoryByCase[returnCase.id] = refundHistorySnap.docs.map(
                                    (d) => ({ id: d.id, ...d.data() })
                                );
                            }
                        } catch (err) {
                            historyErrors[returnCase.id] =
                                err.message || 'Refund history unavailable';
                        }
                    })
                );

                if (!cancelled) {
                    setData({
                        uid,
                        cases,
                        refundsByCase,
                        caseHistoryByCase,
                        refundHistoryByCase,
                        historyErrors,
                        loading: false,
                        error: null,
                    });
                }
            } catch (err) {
                if (!cancelled) {
                    setData({
                        ...initialState,
                        uid,
                        error: err,
                    });
                }
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [uid, reloadToken]);

    const belongsToCurrentUid = data.uid === uid;

    return {
        cases: belongsToCurrentUid ? data.cases : [],
        refundsByCase: belongsToCurrentUid ? data.refundsByCase : {},
        caseHistoryByCase: belongsToCurrentUid ? data.caseHistoryByCase : {},
        refundHistoryByCase: belongsToCurrentUid ? data.refundHistoryByCase : {},
        historyErrors: belongsToCurrentUid ? data.historyErrors : {},
        loading: uid ? !belongsToCurrentUid || data.loading : false,
        error: belongsToCurrentUid ? data.error : null,
        reload: () => setReloadToken((n) => n + 1),
    };
};

export default useCustomerReturns;
