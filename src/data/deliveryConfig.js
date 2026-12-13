/**
 * Delivery configuration helpers (P3-CP4.2) - client side.
 *
 * DISPLAY AND UX ONLY. The trusted checkout Function re-validates the
 * configuration, coverage and totals; nothing here authorizes an order.
 *
 * Pure module: no Firebase imports.
 */

import { majorStringToMinor } from './money.js';

export const DELIVERY_CONFIG_PATH = 'settings/delivery';

/**
 * Normalize a city/area for comparison: trim, lowercase, collapse internal
 * whitespace. Must match `functions/src/deliveryConfig.js`.
 *
 * @param {unknown} value
 * @returns {string}
 */
export const normalizeLocation = (value) =>
    typeof value === 'string'
        ? value.trim().toLowerCase().replace(/\s+/g, ' ')
        : '';

/**
 * Whether an active configuration exists and is well-formed enough to use.
 *
 * @param {object|null} config
 * @returns {boolean}
 */
export const isConfigActive = (config) =>
    Boolean(config) &&
    config.active === true &&
    config.currency === 'PKR' &&
    Number.isSafeInteger(config.feeMinor) &&
    config.feeMinor > 0 &&
    Array.isArray(config.coverage?.cities) &&
    config.coverage.cities.length > 0;

/**
 * Client-side coverage hint. The server remains authoritative.
 *
 * @param {object|null} config
 * @param {string} city
 * @param {string} area
 * @returns {{ supported: boolean, reason: string | null }}
 */
export const checkCoverage = (config, city, area) => {
    if (!isConfigActive(config)) {
        return { supported: false, reason: 'Delivery is not configured yet.' };
    }
    const normalizedCity = normalizeLocation(city);
    if (!normalizedCity) {
        return { supported: false, reason: 'Enter a delivery city.' };
    }
    const entry = config.coverage.cities.find(
        (candidate) => normalizeLocation(candidate.city) === normalizedCity
    );
    if (!entry) {
        return { supported: false, reason: `Delivery may not be available in ${city}.` };
    }
    const areas = Array.isArray(entry.areas) ? entry.areas : [];
    if (areas.length === 0) return { supported: true, reason: null };

    const normalizedArea = normalizeLocation(area);
    if (!normalizedArea) {
        return { supported: false, reason: 'Enter a delivery area.' };
    }
    const areaSupported = areas.some(
        (candidate) => normalizeLocation(candidate) === normalizedArea
    );
    return areaSupported
        ? { supported: true, reason: null }
        : { supported: false, reason: `Delivery may not be available in ${city}, ${area}.` };
};

/**
 * Parse a PKR input string into integer paisa without floating point.
 * Accepts "1500", "1500.5", "1500.50"; rejects negatives, >2 decimals,
 * separators and non-numeric input.
 *
 * @param {string} value
 * @returns {{ ok: true, minor: number } | { ok: false, reason: string }}
 */
export const parsePKRInput = (value) => {
    const raw = String(value ?? '').trim();
    if (!raw) return { ok: false, reason: 'Enter a delivery fee.' };
    if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
        return { ok: false, reason: 'Enter a non-negative amount with at most 2 decimals.' };
    }
    const [whole, fraction = ''] = raw.split('.');
    try {
        return { ok: true, minor: majorStringToMinor(whole, fraction) };
    } catch {
        return { ok: false, reason: 'Amount is too large.' };
    }
};

/**
 * Validate an admin draft before saving.
 *
 * @param {{ active: boolean, feeInput: string, cities: Array<{ city: string, areas: Array<string> }> }} draft
 * @returns {Array<string>} Human-readable errors (empty when valid)
 */
export const validateDraft = (draft) => {
    const errors = [];
    const cities = Array.isArray(draft?.cities) ? draft.cities : [];

    if (draft?.active) {
        const fee = parsePKRInput(draft.feeInput);
        if (!fee.ok) errors.push(fee.reason);
        else if (fee.minor <= 0) {
            errors.push('A delivery fee greater than zero is required before activation.');
        }
        if (cities.length === 0) errors.push('Add at least one supported city before activating.');
    }

    const seenCities = new Set();
    cities.forEach((entry, index) => {
        const city = normalizeLocation(entry?.city);
        if (!city) {
            errors.push(`City ${index + 1} is empty.`);
            return;
        }
        if (seenCities.has(city)) {
            errors.push(`Duplicate city: ${entry.city.trim()}.`);
        }
        seenCities.add(city);

        const seenAreas = new Set();
        for (const area of Array.isArray(entry.areas) ? entry.areas : []) {
            const normalized = normalizeLocation(area);
            if (!normalized) {
                errors.push(`Empty area in ${entry.city.trim()}.`);
                continue;
            }
            if (seenAreas.has(normalized)) {
                errors.push(`Duplicate area "${area.trim()}" in ${entry.city.trim()}.`);
            }
            seenAreas.add(normalized);
        }
    });

    return errors;
};

/**
 * Build the Firestore document payload from a validated draft.
 *
 * @param {{ active: boolean, feeInput: string, cities: Array<{ city: string, areas: Array<string> }> }} draft
 * @param {string} adminUid
 * @returns {object}
 */
export const toConfigPayload = (draft, adminUid) => {
    const cities = (draft.cities || []).map((entry) => ({
        city: entry.city.trim(),
        areas: (entry.areas || []).map((area) => area.trim()).filter(Boolean),
    }));

    const payload = {
        schema: 'dealsonwheels.delivery-config',
        version: 1,
        active: draft.active === true,
        currency: 'PKR',
        coverage: { mode: 'allowlist', cities },
        updatedBy: adminUid,
    };

    if (payload.active) {
        const fee = parsePKRInput(draft.feeInput);
        if (fee.ok && fee.minor > 0) payload.feeMinor = fee.minor;
    } else if (String(draft.feeInput ?? '').trim()) {
        // A draft may keep a fee for convenience, but only when it parses to
        // a positive amount (zero is never a delivery fee).
        const fee = parsePKRInput(draft.feeInput);
        if (fee.ok && fee.minor > 0) payload.feeMinor = fee.minor;
    }

    return payload;
};
