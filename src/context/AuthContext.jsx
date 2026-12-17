import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { authProvider } from '../data/compose.js';
import {
    loadCartItems,
    prepareGuestHandoff,
    bindGuestHandoffToUid,
    getGuestHandoffStatus,
    HANDOFF_IDENTITY,
    HANDOFF_STATUS,
} from '../data/cartStorage';
import {
    hasUsableStoredGuestCartClaim,
    isGuestCartClaimIntegrationEnabled,
    requestGuestCartClaim,
} from '../data/guestCartClaim.js';

const AuthContext = createContext();

export const GUEST_CART_CLAIM_REQUIRED_MESSAGE =
    'Your guest cart could not be secured for this sign-in. Check your connection and try again. Your cart is saved and you are still signed in as a guest.';

/**
 * Existing-account sign-in (`signInWithEmailAndPassword`) changes the active
 * UID. Before that switch happens, make sure the anonymous guest cart has a
 * live one-time migration claim, so the cart can be recovered by the customer
 * afterwards.
 *
 * - Account *linking* (`linkWithCredential`) keeps the anonymous UID, so it
 *   never needs a claim and is intentionally not routed through this guard.
 * - An empty guest cart needs no claim; sign-in proceeds unchanged.
 * - A still-valid stored claim is reused instead of creating a duplicate.
 * - An expired/missing claim is replaced server-side while the anonymous
 *   identity is still active.
 * - If a non-empty cart cannot be secured, the anonymous session is kept and
 *   a retryable error is thrown; the identity is never silently switched.
 */
const ensureGuestCartClaimBeforeIdentityChange = async () => {
    if (!isGuestCartClaimIntegrationEnabled()) return;

    const current = authProvider.getCurrentUser();
    if (!current || current.isAnonymous !== true) return;

    const items = await loadCartItems();
    if (!Array.isArray(items) || items.length === 0) return;

    if (hasUsableStoredGuestCartClaim(current.uid)) return;

    try {
        const claim = await requestGuestCartClaim(authProvider);
        if (
            !claim ||
            typeof claim.claimToken !== 'string' ||
            claim.claimToken.length === 0
        ) {
            throw new Error('guest-cart-claim-unavailable');
        }
    } catch {
        throw new Error(GUEST_CART_CLAIM_REQUIRED_MESSAGE);
    }
};

/**
 * Durably snapshot the guest cart before an identity-changing operation.
 *
 * Runs synchronously before `login()`/`signup()` so no React effect or
 * asynchronous authentication call can race ahead of the persistence write.
 *
 * A signed-in non-anonymous customer who is switching accounts must not
 * overwrite the guest handoff with their own cart, and a handoff already bound
 * to an anonymous UID keeps that binding (it is never reassigned to the
 * customer who signs in).
 */
const preserveGuestCartBeforeIdentityChange = async () => {
    const current = authProvider.getCurrentUser();

    if (current && !current.isAnonymous) {
        // Customer switching accounts: leave the guest handoff untouched.
        return;
    }

    const persisted = authProvider.loadUser();
    if (!current && persisted && persisted.isAnonymous !== true) {
        // A persisted customer profile exists but Firebase has not restored
        // yet. Treat this as a customer session, not a guest.
        return;
    }

    const items = await loadCartItems();
    if (items.length === 0) return;

    // Never overwrite a handoff already owned by a different (or as-yet
    // unknown) Firebase identity. Preserve the original binding intact.
    const existing = getGuestHandoffStatus(current?.uid || null);
    if (existing.status === HANDOFF_STATUS.MISMATCH) return;
    if (
        existing.status === HANDOFF_STATUS.BOUND &&
        existing.reason === 'no-authenticated-identity'
    ) {
        return;
    }

    if (!prepareGuestHandoff(items)) return;

    const uid =
        current?.uid ||
        (persisted?.isAnonymous === true && persisted.id
            ? String(persisted.id)
            : null);

    if (uid) {
        bindGuestHandoffToUid(uid, HANDOFF_IDENTITY.ANONYMOUS);
    }
};

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
};

/**
 * Attach the trusted admin custom claim to the app user object.
 *
 * UX ONLY: admin pages use this to decide what to render. Firestore rules and
 * callable Functions re-verify `request.auth.token.admin` server-side.
 *
 * Claim staleness: Firebase custom claims are embedded in ID tokens, so a
 * grant or revocation may not be observed until the token refreshes (up to
 * one hour) or the user reloads/re-authenticates. After a known privilege
 * change the operational procedure is to force an ID token refresh or require
 * reauthentication. Server-side checks use the same token and have the same
 * window; revocation is not instantaneous.
 *
 * `token` below is NOT a Firebase ID token: it only exposes the verified
 * admin claim for UI checks.
 */
const withAdminClaim = async (appUser, firebaseUser) => {
    let isAdmin = false;
    try {
        if (firebaseUser && typeof firebaseUser.getIdTokenResult === 'function') {
            const tokenResult = await firebaseUser.getIdTokenResult();
            isAdmin = tokenResult?.claims?.admin === true;
        }
    } catch {
        isAdmin = false;
    }
    return { ...appUser, admin: isAdmin, token: { admin: isAdmin } };
};

export const AuthProvider = ({ children }) => {
    // Persistence (validation, parsing, serialization) lives in the adapter.
    // Firebase Auth state is authoritative once initialized.
    const [user, setUser] = useState(() => authProvider.loadUser());
    const [isLoading, setIsLoading] = useState(true);
    const [isResettingPassword, setIsResettingPassword] = useState(false);
    const [resetMessage, setResetMessage] = useState(null);
    const [resetError, setResetError] = useState(null);

    const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
    const [authMode, setAuthMode] = useState('login'); // 'login' or 'signup'

    // Initialize Firebase Auth state listener on mount.
    useEffect(() => {
        authProvider.init();
        const unsubscribe = authProvider.onAuthStateChanged(async (user) => {
            if (user) {
                authProvider.saveUser(user);
                setUser(
                    await withAdminClaim(
                        {
                            id: user.uid,
                            name: user.displayName || '',
                            email: user.email,
                            avatarUrl: user.photoURL || null,
                            isAnonymous: user.isAnonymous || false,
                        },
                        user
                    )
                );
            } else {
                setUser(null);
                authProvider.clearUser();
            }
            setIsLoading(false);
        });
        return unsubscribe;
    }, []);

    /**
     * Force-refresh the ID token and reconcile the admin claim.
     *
     * Custom claims live in the ID token, so a grant/revocation is not seen
     * until the token refreshes. This reads the claim from the refreshed,
     * verifiable token result - never from local/UI state - and on failure
     * keeps the last known value (it never grants access).
     *
     * @returns {Promise<{ ok: boolean, admin?: boolean, reason?: string }>}
     */
    const refreshClaims = useCallback(async () => {
        const current = authProvider.getCurrentUser();
        if (!current || typeof current.getIdTokenResult !== 'function') {
            return { ok: false, reason: 'no-user' };
        }
        try {
            const tokenResult = await current.getIdTokenResult(true);
            const isAdmin = tokenResult?.claims?.admin === true;
            setUser((prev) =>
                prev ? { ...prev, admin: isAdmin, token: { admin: isAdmin } } : prev
            );
            return { ok: true, admin: isAdmin };
        } catch (err) {
            // Keep the last known state; never upgrade access on failure.
            return { ok: false, reason: err?.message || 'refresh-failed' };
        }
    }, []);

    // Reconcile claims when the tab regains focus, throttled so a stale token
    // is refreshed without a request on every focus. Server-side Rules and
    // callables remain the authorization boundary.
    const lastClaimRefreshRef = useRef(0);
    useEffect(() => {
        const handleFocus = () => {
            const now = Date.now();
            if (now - lastClaimRefreshRef.current < 5 * 60 * 1000) return;
            lastClaimRefreshRef.current = now;
            refreshClaims();
        };
        window.addEventListener('focus', handleFocus);
        return () => window.removeEventListener('focus', handleFocus);
    }, [refreshClaims]);

    const login = async (email, password) => {
        // Preserve the guest cart before Firebase changes identity.
        await preserveGuestCartBeforeIdentityChange();

        // Existing-account sign-in changes the active UID. Secure the guest
        // cart with a claim while the anonymous identity is still active. If
        // that fails, throw BEFORE calling Firebase so the anonymous session
        // (and its persisted cart) is left intact.
        await ensureGuestCartClaimBeforeIdentityChange();

        const user = await authProvider.login(email, password);
        setUser(
            await withAdminClaim(
                {
                    id: user.uid,
                    name: user.name,
                    email: user.email,
                    avatarUrl: user.avatarUrl,
                    isAnonymous: user.isAnonymous,
                },
                user
            )
        );
        return user;
    };

    const signup = async (name, email, password) => {
        // Preserve the guest cart before Firebase changes identity.
        await preserveGuestCartBeforeIdentityChange();

        const current = authProvider.getCurrentUser();
        let user;

        if (current?.isAnonymous) {
            // Upgrade the anonymous account in place. Linking preserves the
            // Firebase UID, so the guest handoff stays bound to the same
            // identity and is not reassigned.
            user = await authProvider.linkWithCredential(email, password);
            if (name && typeof user?.updateProfile === 'function') {
                await user.updateProfile({ displayName: name });
            }
        } else {
            user = await authProvider.signup(email, password, name);
        }

        setUser(
            await withAdminClaim(
                {
                    id: user.uid,
                    name: user.name || name || user.displayName || '',
                    email: user.email,
                    avatarUrl: user.avatarUrl || user.photoURL || null,
                    isAnonymous: false,
                },
                user
            )
        );
        return user;
    };

    const logout = async () => {
        await authProvider.logout();
        setUser(null);
    };

    /**
     * Send a password-reset email to the given address.
     *
     * Responses are intentionally non-enumerating: whether or not the email
     * is registered, the user receives the same success guidance. This
     * prevents attackers from probing which email addresses exist.
     */
    const resetPassword = async (email) => {
        setIsResettingPassword(true);
        setResetMessage(null);
        setResetError(null);
        try {
            await authProvider.resetPassword(email);
            setResetMessage(
                'If an account exists for that email, a password-reset link has been sent.'
            );
        } catch {
            // Same non-enumerating guidance on error
            setResetMessage(
                'If an account exists for that email, a password-reset link has been sent.'
            );
        } finally {
            setIsResettingPassword(false);
        }
    };

    const openLogin = () => {
        setAuthMode('login');
        setIsAuthModalOpen(true);
    };

    const openSignup = () => {
        setAuthMode('signup');
        setIsAuthModalOpen(true);
    };

    const closeAuthModal = () => {
        setIsAuthModalOpen(false);
    };

    return (
        <AuthContext.Provider value={{
            user,
            isLoading,
            refreshClaims,
            login,
            signup,
            resetPassword,
            isResettingPassword,
            resetMessage,
            resetError,
            logout,
            isAuthModalOpen,
            authMode,
            setAuthMode,
            openLogin,
            openSignup,
            closeAuthModal
        }}>
            {children}
        </AuthContext.Provider>
    );
};
