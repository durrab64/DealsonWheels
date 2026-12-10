/**
 * Client data contract for the trusted guest-to-customer cart migration
 * (CP5.4). Bridges the CP3 guest handoff storage with the server-side
 * Cloud Functions migration authority.
 *
 * Security model (must hold on the client too):
 * - The client NEVER supplies ownership, source UID, or cart items to the
 *   server. It only stores and replays a one-time claim capability token
 *   (`claimId.secret`) that the server created for the authenticated
 *   anonymous session.
 * - The token is NOT a secret from the anonymous session itself (it created
 *   it), but it must never be logged, exported, or embedded in analytics.
 * - No migration ever runs automatically: `confirmGuestCartMigration` is
 *   only ever called by an explicit customer action after the preview
 *   summary has been shown.
 *
 * All functions are inert unless the integration flag is enabled
 * (`VITE_GUEST_CART_CLAIMS === 'true'`, or the functions emulator is
 * configured), so the existing CP1-CP5.3 behavior and test baseline are
 * untouched.
 */

export const GUEST_CLAIM_STORAGE_KEY = 'cart:guest-claim';
export const GUEST_CLAIM_SCHEMA = 'dealsonwheels.guest-cart-claim';
export const GUEST_CLAIM_VERSION = 1;

const CLAIM_THROTTLE_MS = 10 * 60 * 1000;

const isNonEmptyString = (value) =>
    typeof value === 'string' && value.length > 0;

/**
 * Whether the guest cart claim integration is enabled. Defaults to OFF so
 * nothing changes for existing users or tests unless explicitly enabled.
 */
export const isGuestCartClaimIntegrationEnabled = () => {
    if (import.meta.env.VITE_GUEST_CART_CLAIMS === 'true') return true;
    if (isNonEmptyString(import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST)) {
        return true;
    }
    return false;
};

const readStoredClaim = () => {
    try {
        const raw = localStorage.getItem(GUEST_CLAIM_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (
            !parsed ||
            typeof parsed !== 'object' ||
            parsed.schema !== GUEST_CLAIM_SCHEMA ||
            parsed.version !== GUEST_CLAIM_VERSION ||
            !isNonEmptyString(parsed.claimToken) ||
            typeof parsed.createdAt !== 'number' ||
            typeof parsed.expiresAt !== 'number'
        ) {
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
};

const writeStoredClaim = (record) => {
    try {
        localStorage.setItem(GUEST_CLAIM_STORAGE_KEY, JSON.stringify(record));
        return true;
    } catch {
        return false;
    }
};

/**
 * Persist a freshly issued claim token locally so the guest can carry it to
 * the sign-in screen (the migration is completed on another device/session
 * in the same browser, after the customer signs in).
 *
 * @param {string} claimToken
 * @param {{ guestItemCount?: number, expiresAt?: number }} [meta]
 * @returns {boolean}
 */
export const storeGuestCartClaimToken = (claimToken, meta = {}) => {
    if (!isNonEmptyString(claimToken)) return false;
    return writeStoredClaim({
        schema: GUEST_CLAIM_SCHEMA,
        version: GUEST_CLAIM_VERSION,
        claimToken,
        guestItemCount:
            Number.isSafeInteger(meta.guestItemCount) && meta.guestItemCount >= 0
                ? meta.guestItemCount
                : null,
        anonUid: isNonEmptyString(meta.anonUid) ? meta.anonUid : null,
        createdAt: Date.now(),
        expiresAt:
            Number.isFinite(meta.expiresAt) && meta.expiresAt > Date.now()
                ? meta.expiresAt
                : Date.now() + 15 * 60 * 1000,
    });
};

/**
 * Read the locally stored claim token, or null when absent/expired.
 * Expired tokens are left in place (never silently removed); the server
 * remains the authority on expiry.
 */
export const getStoredGuestCartClaimToken = () => {
    const record = readStoredClaim();
    if (!record) return null;
    return record.claimToken;
};

/**
 * Whether a locally stored claim exists that is still plausibly unexpired.
 * Optionally checks that the claim was created for the given anonymous UID,
 * so a stale claim from a different guest session is not reused.
 *
 * @param {string} [anonUid]
 */
export const hasUsableStoredGuestCartClaim = (anonUid) => {
    const record = readStoredClaim();
    if (!record || record.expiresAt <= Date.now()) return false;
    if (anonUid && record.anonUid && record.anonUid !== anonUid) return false;
    return true;
};

/**
 * Clear the locally stored claim token. Only called after a VERIFIED
 * migration result (or explicit expiry handling) — never merely because
 * authentication succeeded.
 */
export const clearStoredGuestCartClaimToken = () => {
    try {
        localStorage.removeItem(GUEST_CLAIM_STORAGE_KEY);
        return true;
    } catch {
        return false;
    }
};

// ---------------------------------------------------------------------------
// Callable wrappers (firebase/functions). Loaded lazily so the module stays
// inert (no network/SDK work) until actually used.
// ---------------------------------------------------------------------------

let functionsModulePromise = null;
let functionsInstance = null;

const loadFunctionsModule = async () => {
    if (!functionsModulePromise) {
        functionsModulePromise = import('firebase/functions');
    }
    return functionsModulePromise;
};

const getFunctionsInstance = async () => {
    if (functionsInstance) return functionsInstance;
    const { getFunctions } = await loadFunctionsModule();
    const { app } = await import('../firebase/config.js');
    functionsInstance = getFunctions(app, 'asia-south1');

    const host = import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST;
    if (isNonEmptyString(host)) {
        const { connectFunctionsEmulator } = await loadFunctionsModule();
        const port = Number.parseInt(
            import.meta.env.VITE_FUNCTIONS_EMULATOR_PORT || '5001',
            10
        );
        connectFunctionsEmulator(functionsInstance, host, port);
    }
    return functionsInstance;
};

const callFunction = async (name, payload) => {
    const { httpsCallable } = await loadFunctionsModule();
    const functions = await getFunctionsInstance();
    const callable = httpsCallable(functions, name);
    const result = await callable(payload);
    return result.data;
};

/**
 * Ask the server (as the authenticated anonymous guest) to create a one-time
 * cart claim capability. The server reads the guest cart itself; no cart
 * items are ever sent from the client.
 *
 * @param {object} auth The app auth provider (must expose currentUser).
 * @returns {Promise<{ claimToken: string, guestItemCount: number, expiresAt: number } | null>}
 *   null when the integration is disabled or the caller is not anonymous.
 */
export const requestGuestCartClaim = async (auth) => {
    if (!isGuestCartClaimIntegrationEnabled()) return null;
    const currentUser = auth && auth.getCurrentUser ? auth.getCurrentUser() : auth && auth.currentUser;
    if (!currentUser) return null;
    if (currentUser.isAnonymous !== true) return null;

    const result = await callFunction('createGuestCartClaim', {});
    if (!result || !isNonEmptyString(result.claimToken)) return null;
    storeGuestCartClaimToken(result.claimToken, {
        guestItemCount: result.guestItemCount,
        expiresAt: result.expiresAt,
        anonUid: currentUser.uid,
    });
    return result;
};

/**
 * Fetch the migration preview as the signed-in customer. Returns the display
 * summary, conflicts and the one-time confirmationId. No cart is modified.
 *
 * @param {object} auth
 * @returns {Promise<{ ok: boolean, confirmationId: string, summary: object, conflicts: Array, itemSummaries: Array, sessionExpiresAt: number }>}
 */
export const fetchGuestCartMigrationPreview = async (auth) => {
    if (!isGuestCartClaimIntegrationEnabled()) {
        throw new Error('guest-cart-claim-integration-disabled');
    }
    const currentUser = auth && auth.getCurrentUser ? auth.getCurrentUser() : auth && auth.currentUser;
    if (!currentUser || currentUser.isAnonymous === true) {
        throw new Error('customer-authentication-required');
    }
    const claimToken = getStoredGuestCartClaimToken();
    if (!claimToken) throw new Error('no-guest-cart-claim');

    return callFunction('getGuestCartMigrationPreview', { claimToken });
};

/**
 * Execute the migration as the signed-in customer, ONLY after the customer
 * explicitly accepted the preview summary. Requires the confirmationId
 * issued by `fetchGuestCartMigrationPreview`.
 *
 * @param {object} auth
 * @param {string} confirmationId
 * @returns {Promise<{ ok: boolean, migrationId?: string, summary?: object, conflicts?: Array, idempotent?: boolean }>}
 */
export const confirmGuestCartMigration = async (auth, confirmationId) => {
    if (!isGuestCartClaimIntegrationEnabled()) {
        throw new Error('guest-cart-claim-integration-disabled');
    }
    if (!isNonEmptyString(confirmationId)) {
        throw new Error('confirmation-required');
    }
    const currentUser = auth && auth.getCurrentUser ? auth.getCurrentUser() : auth && auth.currentUser;
    if (!currentUser || currentUser.isAnonymous === true) {
        throw new Error('customer-authentication-required');
    }
    const claimToken = getStoredGuestCartClaimToken();
    if (!claimToken) throw new Error('no-guest-cart-claim');

    const result = await callFunction('confirmGuestCartMigration', {
        claimToken,
        confirmationId,
    });
    // Only a verified success clears the local token. Idempotent repeats
    // also return the stored result, so clearing here is safe either way.
    if (result && result.ok) {
        clearStoredGuestCartClaimToken();
    }
    return result;
};

/**
 * Fire-and-forget claim trigger for CartContext. Never throws, never blocks
 * the cart mutation queue, and throttles itself while an unexpired local
 * claim exists. Failures are silently ignored — the cart keeps working.
 *
 * @param {object} auth
 * @returns {Promise<void>}
 */
export const maybeCreateGuestCartClaim = async (auth) => {
    try {
        if (!isGuestCartClaimIntegrationEnabled()) return;
        if (hasUsableStoredGuestCartClaim()) return;
        await requestGuestCartClaim(auth);
    } catch {
        // Non-fatal by design: claim creation must never break cart usage.
    }
};
