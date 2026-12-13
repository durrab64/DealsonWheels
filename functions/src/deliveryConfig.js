/**
 * Delivery configuration domain (P3-CP4.2).
 *
 * Trusted, server-side interpretation of `settings/delivery`:
 *   {
 *     schema: 'dealsonwheels.delivery-config',
 *     version: 1,
 *     active: boolean,
 *     currency: 'PKR',
 *     feeMinor: integer paisa,
 *     coverage: { mode: 'allowlist', cities: [{ city, areas: [] }] },
 *     updatedAt: Timestamp,
 *     updatedBy: admin uid
 *   }
 *
 * Fail-closed: a missing, inactive or malformed configuration rejects
 * checkout. No default fee, no free-delivery assumption and no nationwide
 * coverage are ever inferred.
 *
 * Pure module: no Firebase imports, so it is unit-testable.
 */

const CONFIG_PATH = 'settings/delivery';
const SCHEMA = 'dealsonwheels.delivery-config';
const VERSION = 1;
const CURRENCY = 'PKR';
const MAX_CITIES = 100;
const MAX_AREAS_PER_CITY = 100;
const MAX_LOCATION_LENGTH = 80;

class DeliveryConfigError extends Error {
    constructor(code, message) {
        super(message);
        this.name = 'DeliveryConfigError';
        this.code = code;
    }
}

/**
 * Normalize a city/area value for comparison: trim, lowercase, collapse
 * internal whitespace. Non-strings become ''.
 */
const normalizeLocation = (value) =>
    typeof value === 'string'
        ? value.trim().toLowerCase().replace(/\s+/g, ' ')
        : '';

const isValidLocation = (value) => {
    const normalized = normalizeLocation(value);
    return (
        normalized.length > 0 &&
        normalized.length <= MAX_LOCATION_LENGTH
    );
};

/**
 * Validate a raw `settings/delivery` document.
 *
 * @param {object|null|undefined} data Document data (undefined if missing)
 * @returns {{ feeMinor: number, version: number, cities: Array<{ city: string, areas: Array<string> }> }}
 * @throws {DeliveryConfigError}
 */
const validateDeliveryConfig = (data) => {
    if (!data) {
        throw new DeliveryConfigError(
            'delivery-not-configured',
            'Delivery is not configured'
        );
    }
    if (data.schema !== SCHEMA || data.version !== VERSION) {
        throw new DeliveryConfigError(
            'delivery-config-invalid',
            'Delivery configuration has an unsupported schema or version'
        );
    }
    if (data.active !== true) {
        throw new DeliveryConfigError(
            'delivery-not-configured',
            'Delivery is not active'
        );
    }
    if (data.currency !== CURRENCY) {
        throw new DeliveryConfigError(
            'delivery-config-invalid',
            'Delivery configuration currency must be PKR'
        );
    }
    // OD-1: free delivery was NOT approved. An active configuration needs a
    // strictly positive fee; zero is invalid and fails closed.
    if (!Number.isSafeInteger(data.feeMinor) || data.feeMinor <= 0) {
        throw new DeliveryConfigError(
            'delivery-config-invalid',
            'Delivery fee must be a positive integer (paisa)'
        );
    }
    const coverage = data.coverage;
    if (
        !coverage ||
        coverage.mode !== 'allowlist' ||
        !Array.isArray(coverage.cities) ||
        coverage.cities.length === 0 ||
        coverage.cities.length > MAX_CITIES
    ) {
        throw new DeliveryConfigError(
            'delivery-config-invalid',
            'Delivery coverage must be a non-empty allowlist'
        );
    }

    const cities = coverage.cities.map((entry) => {
        if (!entry || typeof entry !== 'object' || !isValidLocation(entry.city)) {
            throw new DeliveryConfigError(
                'delivery-config-invalid',
                'Every coverage entry needs a valid city'
            );
        }
        const areas = entry.areas === undefined ? [] : entry.areas;
        if (
            !Array.isArray(areas) ||
            areas.length > MAX_AREAS_PER_CITY ||
            areas.some((area) => !isValidLocation(area))
        ) {
            throw new DeliveryConfigError(
                'delivery-config-invalid',
                'Coverage areas must be valid location strings'
            );
        }
        return {
            city: entry.city.trim(),
            areas: areas.map((area) => area.trim()),
        };
    });

    return { feeMinor: data.feeMinor, version: data.version, cities };
};

/**
 * Check whether a delivery city/area is covered.
 *
 * @param {{ cities: Array<{ city: string, areas: Array<string> }> }} config
 * @param {string} city
 * @param {string} area
 * @throws {DeliveryConfigError} `delivery-area-unsupported`
 */
const assertCoverage = (config, city, area) => {
    const normalizedCity = normalizeLocation(city);
    const normalizedArea = normalizeLocation(area);

    if (!normalizedCity) {
        throw new DeliveryConfigError(
            'delivery-area-unsupported',
            'A delivery city is required'
        );
    }

    const entry = config.cities.find(
        (candidate) => normalizeLocation(candidate.city) === normalizedCity
    );
    if (!entry) {
        throw new DeliveryConfigError(
            'delivery-area-unsupported',
            `Delivery is not available in ${city}`
        );
    }

    // Empty area list = whole city is supported.
    if (entry.areas.length === 0) return;

    const areaSupported =
        normalizedArea.length > 0 &&
        entry.areas.some(
            (candidate) => normalizeLocation(candidate) === normalizedArea
        );
    if (!areaSupported) {
        throw new DeliveryConfigError(
            'delivery-area-unsupported',
            `Delivery is not available in ${city}, ${area}`
        );
    }
};

/**
 * Add the trusted delivery fee to the trusted subtotal.
 *
 * @param {number} subtotalMinor
 * @param {number} deliveryFeeMinor
 * @returns {number} totalMinor
 * @throws {DeliveryConfigError} `order-total-invalid`
 */
const computeOrderTotal = (subtotalMinor, deliveryFeeMinor) => {
    const totalMinor = subtotalMinor + deliveryFeeMinor;
    if (
        !Number.isSafeInteger(subtotalMinor) ||
        subtotalMinor < 0 ||
        !Number.isSafeInteger(deliveryFeeMinor) ||
        deliveryFeeMinor < 0 ||
        !Number.isSafeInteger(totalMinor)
    ) {
        throw new DeliveryConfigError(
            'order-total-invalid',
            'Order total is not a valid paisa amount'
        );
    }
    return totalMinor;
};

module.exports = {
    CONFIG_PATH,
    SCHEMA,
    VERSION,
    CURRENCY,
    MAX_CITIES,
    MAX_AREAS_PER_CITY,
    DeliveryConfigError,
    normalizeLocation,
    validateDeliveryConfig,
    assertCoverage,
    computeOrderTotal,
};
