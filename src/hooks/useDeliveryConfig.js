/**
 * Delivery configuration loader/saver (P3-CP4.2).
 *
 * Reads `settings/delivery` for display; writes are admin-only and are
 * validated again by Firestore rules and the trusted checkout Function.
 */

import { useEffect, useState } from 'react';
import { getFirestore, doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { app } from '../firebase/config.js';
import { DELIVERY_CONFIG_PATH, toConfigPayload } from '../data/deliveryConfig';

const db = getFirestore(app);

export const fetchDeliveryConfig = async () => {
    const snap = await getDoc(doc(db, DELIVERY_CONFIG_PATH));
    return snap.exists() ? snap.data() : null;
};

/**
 * Persist a draft/delivery configuration. Requires an admin ID token; the
 * rules enforce the claim and the document envelope.
 *
 * @param {{ active: boolean, feeInput: string, cities: Array<object> }} draft
 * @param {string} adminUid
 */
export const saveDeliveryConfig = async (draft, adminUid) => {
    const payload = toConfigPayload(draft, adminUid);
    await setDoc(doc(db, DELIVERY_CONFIG_PATH), {
        ...payload,
        updatedAt: serverTimestamp(),
    });
    return payload;
};

/**
 * Load the delivery configuration for checkout display.
 */
export const useDeliveryConfig = () => {
    const [config, setConfig] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [reloadToken, setReloadToken] = useState(0);

    useEffect(() => {
        let cancelled = false;
        // No synchronous setState here: the initial state is loading and the
        // reload handler resets it before bumping the token.
        fetchDeliveryConfig()
            .then((data) => {
                if (!cancelled) setConfig(data);
            })
            .catch((err) => {
                if (!cancelled) setError(err);
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => { cancelled = true; };
    }, [reloadToken]);

    const reload = () => {
        setLoading(true);
        setError(null);
        setReloadToken((n) => n + 1);
    };

    return { config, loading, error, reload };
};

export default useDeliveryConfig;
