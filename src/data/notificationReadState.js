/**
 * Device-local read state for derived notifications (P3-CP7).
 *
 * Only deterministic event IDs are stored - never notification content,
 * customer data or payment details. Read state does NOT synchronize across
 * devices.
 */

export const READ_STATE_KEY = 'notifications:read:v1';
export const MAX_STORED_IDS = 500;

/**
 * Load the set of read event IDs. Corrupted or unexpected data yields an
 * empty set instead of throwing.
 *
 * @returns {Set<string>}
 */
export const loadReadIds = () => {
    try {
        const raw = localStorage.getItem(READ_STATE_KEY);
        if (!raw) return new Set();
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return new Set();
        return new Set(
            parsed
                .filter((id) => typeof id === 'string' && id.length > 0)
                .slice(-MAX_STORED_IDS)
        );
    } catch {
        return new Set();
    }
};

/**
 * Persist the read-ID set (bounded, newest kept).
 *
 * @param {Set<string>|Array<string>} ids
 */
export const saveReadIds = (ids) => {
    try {
        const list = Array.from(ids)
            .filter((id) => typeof id === 'string' && id.length > 0)
            .slice(-MAX_STORED_IDS);
        localStorage.setItem(READ_STATE_KEY, JSON.stringify(list));
        return true;
    } catch {
        return false;
    }
};

/**
 * Mark one event as read (idempotent).
 *
 * @param {string} id
 * @returns {Set<string>} the updated read set
 */
export const markRead = (id) => {
    const ids = loadReadIds();
    if (typeof id === 'string' && id) {
        ids.delete(id);
        ids.add(id);
    }
    saveReadIds(ids);
    return ids;
};

/**
 * Mark every given event as read.
 *
 * @param {Array<string>} eventIds
 * @returns {Set<string>} the updated read set
 */
export const markAllRead = (eventIds) => {
    const ids = loadReadIds();
    for (const id of Array.isArray(eventIds) ? eventIds : []) {
        if (typeof id !== 'string' || !id) continue;
        ids.delete(id);
        ids.add(id);
    }
    saveReadIds(ids);
    return ids;
};

/**
 * Whether a notification is read, honouring legacy status-based read marks.
 *
 * Before P3-CP6.1.2 notifications used `${caseId}:case:<status>` and
 * `${caseId}:refund:<status>`. A history-derived notification carries a
 * `legacyId` only when its status is unambiguous, so an old mark maps to
 * exactly the event it represented - never to earlier events.
 *
 * @param {Set<string>} readIds
 * @param {{ id: string, legacyId?: string | null }} notification
 * @returns {boolean}
 */
export const isNotificationRead = (readIds, notification) => {
    if (!readIds || !notification || typeof notification.id !== 'string') return false;
    if (readIds.has(notification.id)) return true;
    return Boolean(
        typeof notification.legacyId === 'string' &&
        notification.legacyId &&
        readIds.has(notification.legacyId)
    );
};

export const clearReadIds = () => {
    try {
        localStorage.removeItem(READ_STATE_KEY);
    } catch {
        // Ignore storage errors.
    }
};
