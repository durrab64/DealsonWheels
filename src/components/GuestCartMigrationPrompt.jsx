import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    AlertTriangle,
    ArrowRight,
    CheckCircle2,
    Loader2,
    PackageCheck,
    RefreshCw,
    ShieldCheck,
    ShoppingBag,
    X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { authProvider } from '../data/compose.js';
import {
    confirmGuestCartMigration,
    fetchGuestCartMigrationPreview,
    getStoredGuestCartClaimToken,
    isGuestCartClaimIntegrationEnabled,
} from '../data/guestCartClaim.js';
import { formatMoney } from '../data/money';
import useDialogA11y from '../hooks/useDialogA11y';
import './GuestCartMigrationPrompt.css';

export const GUEST_CART_CLAIM_OPEN_EVENT = 'guest-cart-claim:open';
const CLAIM_CHANGED_EVENT = 'guest-cart-claim:changed';
const DISMISS_KEY = 'cart:guest-claim-prompt-dismissed';

const readDismissed = () => {
    try {
        return sessionStorage.getItem(DISMISS_KEY) === '1';
    } catch {
        return false;
    }
};

const markDismissed = () => {
    try {
        sessionStorage.setItem(DISMISS_KEY, '1');
    } catch {
        // Storage unavailable: dismissal is best-effort only.
    }
};

const ERRORS = {
    'claim-expired': {
        message:
            'This guest cart has expired. It can no longer be restored, and your current cart was not changed.',
        retryable: false,
    },
    'claim-already-used': {
        message:
            'This guest cart has already been restored. Nothing else was changed.',
        retryable: false,
    },
    'invalid-claim': {
        message:
            'This guest cart link is not valid. Nothing was merged or deleted.',
        retryable: false,
    },
    'claim-unavailable': {
        message:
            'This guest cart is no longer available to restore. Nothing was changed.',
        retryable: false,
    },
    'claim-superseded': {
        message:
            'This guest cart was replaced by a newer guest session. Nothing was changed.',
        retryable: false,
    },
    'no-guest-cart-claim': {
        message: 'No guest cart is waiting to be restored.',
        retryable: false,
    },
    'migration-session-invalid': {
        message:
            'Your confirmation expired before it was used. Nothing was merged. Refresh the preview and try again.',
        retryable: true,
    },
    'migration-too-large': {
        message:
            'This cart is too large to migrate safely in one step. Remove a few items and try again. Nothing was merged or deleted.',
        retryable: false,
    },
    'claim-already-pending': {
        message:
            'A guest cart recovery is already in progress for this session. Please finish or cancel it first.',
        retryable: false,
    },
    'customer-authentication-required': {
        message: 'Sign in with your customer account to review this guest cart.',
        retryable: false,
    },
    'guest-cart-claim-integration-disabled': {
        message: 'Guest cart recovery is not available right now.',
        retryable: false,
    },
};

const KNOWN_REASONS = Object.keys(ERRORS);

const reasonFromError = (error) => {
    const message = String(error?.message || '');
    return KNOWN_REASONS.find((reason) => message.includes(reason));
};

const errorView = (reason) =>
    ERRORS[reason] || {
        message:
            'The guest cart could not be restored. Nothing was merged or deleted. Please try again.',
        retryable: true,
    };

const priceLabelFor = (item) => {
    if (item.priceStatus === 'resolved' && item.unitPrice) {
        return formatMoney(item.unitPrice);
    }
    if (typeof item.legacyPrice === 'string' && item.legacyPrice) {
        return item.legacyPrice;
    }
    return 'Price needs review';
};

const originLabel = (origin) => {
    if (origin === 'both') return 'In both carts';
    if (origin === 'guest') return 'From guest cart';
    return 'Already in your cart';
};

/**
 * Explicit customer review + confirmation for the trusted guest-to-customer
 * cart migration (CP5.4.1).
 *
 * - The authoritative preview comes from the Cloud Function; this component
 *   never calculates a merge itself.
 * - Nothing is migrated until the customer presses "Confirm and restore cart".
 * - Cancelling only dismisses the prompt for this browser session; it never
 *   clears the claim or changes either cart.
 * - The local claim token is cleared by the data layer ONLY after the server
 *   verifies a successful migration.
 */
const GuestCartMigrationPrompt = () => {
    const { user } = useAuth();
    const { refreshCart } = useCart();

    const [isOpen, setIsOpen] = useState(false);
    const [preview, setPreview] = useState(null);
    const [status, setStatus] = useState('idle');
    const [errorReason, setErrorReason] = useState(null);
    const [successMessage, setSuccessMessage] = useState('');

    const fetchingRef = useRef(false);
    const submittingRef = useRef(false);
    const confirmButtonRef = useRef(null);

    const enabled = isGuestCartClaimIntegrationEnabled();
    const isCustomer = Boolean(user && user.isAnonymous !== true);

    const loadPreview = useCallback(async () => {
        if (!enabled || !isCustomer) return;
        if (fetchingRef.current) return;
        fetchingRef.current = true;

        setIsOpen(true);
        setStatus('loading');
        setErrorReason(null);

        try {
            const result = await fetchGuestCartMigrationPreview(authProvider);
            setPreview(result);
            setStatus('ready');
        } catch (error) {
            setErrorReason(reasonFromError(error) || 'unknown');
            setStatus('error');
        } finally {
            fetchingRef.current = false;
        }
    }, [enabled, isCustomer]);

    const handleClose = useCallback(() => {
        if (submittingRef.current) return;
        // Cancel / not now: preserve the claim and never mutate either cart.
        if (status !== 'success') markDismissed();
        setIsOpen(false);
        if (status !== 'success') {
            setErrorReason(null);
            setStatus('idle');
        }
    }, [status]);

    const dialogRef = useDialogA11y(isOpen, handleClose, {
        initialFocusRef: confirmButtonRef,
    });

    // Discoverable once per browser session when a signed-in customer still
    // holds an unused claim. Never automatic migration: this only opens the
    // review dialog.
    useEffect(() => {
        if (!enabled || !isCustomer) return;
        if (readDismissed()) return;
        if (!getStoredGuestCartClaimToken()) return;
        loadPreview();
    }, [enabled, isCustomer, loadPreview]);

    // The cart page banner (and any other surface) can reopen the review.
    useEffect(() => {
        const handleOpen = () => {
            if (!enabled || !isCustomer) return;
            if (!getStoredGuestCartClaimToken()) return;
            if (isOpen && status === 'ready') return;
            loadPreview();
        };
        window.addEventListener(GUEST_CART_CLAIM_OPEN_EVENT, handleOpen);
        return () =>
            window.removeEventListener(GUEST_CART_CLAIM_OPEN_EVENT, handleOpen);
    }, [enabled, isCustomer, isOpen, status, loadPreview]);

    const handleConfirm = async () => {
        if (!preview?.confirmationId) return;
        if (submittingRef.current) return;
        submittingRef.current = true;

        setStatus('confirming');
        setErrorReason(null);

        try {
            const result = await confirmGuestCartMigration(
                authProvider,
                preview.confirmationId
            );
            if (!result || result.ok !== true) {
                throw new Error('migration-failed');
            }

            // Hydrate the authoritative Firestore cart written by the server.
            // No local merge math is ever applied.
            await refreshCart();

            markDismissed();
            setSuccessMessage(
                result.idempotent
                    ? 'Your guest cart was already restored. Your cart is up to date.'
                    : 'Guest cart restored. Your items are now in your customer cart.'
            );
            setStatus('success');
            window.dispatchEvent(new Event(CLAIM_CHANGED_EVENT));
        } catch (error) {
            // Preserve the claim and both carts for a safe retry.
            setErrorReason(reasonFromError(error) || 'unknown');
            setStatus('error');
        } finally {
            submittingRef.current = false;
        }
    };

    if (!enabled || !isCustomer) return null;

    const summary = preview?.summary || null;
    const items = Array.isArray(preview?.itemSummaries)
        ? preview.itemSummaries
        : [];
    const conflicts = Array.isArray(preview?.conflicts)
        ? preview.conflicts
        : [];
    const tooLarge = Boolean(preview?.tooLarge);
    const error = status === 'error' ? errorView(errorReason) : null;

    const conflictName = (productId) =>
        items.find((item) => item.id === productId)?.name || 'Item';

    return (
        isOpen && (
            <div
                className="gcm-backdrop"
                onMouseDown={(event) => {
                    if (event.target === event.currentTarget) handleClose();
                }}
            >
                <section
                    ref={dialogRef}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="gcm-title"
                    aria-describedby="gcm-description"
                    tabIndex={-1}
                    className="gcm-dialog"
                >
                        <button
                            type="button"
                            className="gcm-close"
                            aria-label="Close guest cart review"
                            onClick={handleClose}
                            disabled={status === 'confirming'}
                        >
                            <X size={18} aria-hidden="true" />
                        </button>

                        <header className="gcm-header">
                            <span className="gcm-kicker">
                                <PackageCheck size={16} aria-hidden="true" />
                                Guest cart recovery
                            </span>
                            <h2 id="gcm-title" className="gcm-title">
                                {status === 'success'
                                    ? 'Your guest cart is restored'
                                    : 'Restore your guest cart?'}
                            </h2>
                            <p id="gcm-description" className="gcm-description">
                                {status === 'success'
                                    ? 'Your customer cart has been refreshed from the server.'
                                    : 'We found the cart you built before signing in. Review exactly what will be merged with your current cart.'}
                            </p>
                        </header>

                        <div className="gcm-body" aria-live="polite">
                            {status === 'loading' && (
                                <div className="gcm-status" role="status">
                                    <Loader2
                                        size={28}
                                        className="gcm-spin"
                                        aria-hidden="true"
                                    />
                                    <p>Preparing your guest cart preview…</p>
                                    <p className="gcm-muted">
                                        Nothing is being merged yet.
                                    </p>
                                </div>
                            )}

                            {error && (
                                <div className="gcm-error" role="alert">
                                    <AlertTriangle
                                        size={20}
                                        aria-hidden="true"
                                    />
                                    <div>
                                        <p>{error.message}</p>
                                        {error.retryable && (
                                            <button
                                                type="button"
                                                className="gcm-inline-retry"
                                                onClick={loadPreview}
                                            >
                                                <RefreshCw
                                                    size={14}
                                                    aria-hidden="true"
                                                />
                                                Refresh preview
                                            </button>
                                        )}
                                    </div>
                                </div>
                            )}

                            {status === 'success' && (
                                <div className="gcm-success" role="status">
                                    <CheckCircle2
                                        size={40}
                                        aria-hidden="true"
                                    />
                                    <p>{successMessage}</p>
                                    <p className="gcm-muted">
                                        The guest copy was removed only after
                                        the server verified the customer cart
                                        write.
                                    </p>
                                </div>
                            )}

                            {(status === 'ready' ||
                                status === 'confirming') &&
                                preview && (
                                    <>
                                        <div className="gcm-summary-grid">
                                            <div className="gcm-summary-card">
                                                <span>Guest items</span>
                                                <strong>
                                                    {summary?.guestItemCount ?? 0}
                                                </strong>
                                            </div>
                                            <div className="gcm-summary-card">
                                                <span>Your items</span>
                                                <strong>
                                                    {summary?.customerItemCount ??
                                                        0}
                                                </strong>
                                            </div>
                                            <div className="gcm-summary-card">
                                                <span>After restore</span>
                                                <strong>
                                                    {summary?.mergedItemCount ??
                                                        0}
                                                </strong>
                                            </div>
                                        </div>

                                        <div className="gcm-merge-notice">
                                            <ShieldCheck
                                                size={18}
                                                aria-hidden="true"
                                            />
                                            <p>
                                                <strong>
                                                    No merge has happened yet.
                                                </strong>{' '}
                                                Your guest cart stays untouched
                                                until you confirm below.
                                            </p>
                                        </div>

                                        {tooLarge && (
                                            <div
                                                className="gcm-error"
                                                role="alert"
                                            >
                                                <AlertTriangle
                                                    size={20}
                                                    aria-hidden="true"
                                                />
                                                <p>
                                                    This cart is too large to
                                                    migrate safely in one step.
                                                    Remove a few items from
                                                    either cart and try again.
                                                    Nothing will be truncated.
                                                </p>
                                            </div>
                                        )}

                                        <div className="gcm-section">
                                            <h3 className="gcm-section-title">
                                                <ShoppingBag
                                                    size={16}
                                                    aria-hidden="true"
                                                />
                                                What will be in your cart
                                            </h3>
                                            <ul className="gcm-item-list">
                                                {items.map((item) => {
                                                    const unresolved =
                                                        item.source ===
                                                            'legacy' ||
                                                        item.priceStatus !==
                                                            'resolved';
                                                    return (
                                                        <li
                                                            key={item.id}
                                                            className="gcm-item"
                                                        >
                                                            <div className="gcm-item-main">
                                                                <div className="gcm-item-name-row">
                                                                    <span className="gcm-item-name">
                                                                        {
                                                                            item.name
                                                                        }
                                                                    </span>
                                                                    <span className="gcm-item-qty">
                                                                        ×
                                                                        {
                                                                            item.quantity
                                                                        }
                                                                    </span>
                                                                </div>
                                                                <div className="gcm-item-meta">
                                                                    <span className="gcm-badge">
                                                                        {originLabel(
                                                                            item.origin
                                                                        )}
                                                                    </span>
                                                                    {unresolved && (
                                                                        <span className="gcm-badge gcm-badge-warn">
                                                                            Unresolved
                                                                            legacy
                                                                            price
                                                                        </span>
                                                                    )}
                                                                    {item.overflowQuantity >
                                                                        0 && (
                                                                        <span className="gcm-badge gcm-badge-warn">
                                                                            +
                                                                            {
                                                                                item.overflowQuantity
                                                                            }{' '}
                                                                            beyond
                                                                            the
                                                                            99-unit
                                                                            cap
                                                                            (preserved)
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                {unresolved && (
                                                                    <p className="gcm-item-note">
                                                                        Kept
                                                                        exactly
                                                                        as it
                                                                        is and
                                                                        never
                                                                        converted.
                                                                    </p>
                                                                )}
                                                            </div>
                                                            <span className="gcm-item-price">
                                                                {priceLabelFor(
                                                                    item
                                                                )}
                                                            </span>
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        </div>

                                        {conflicts.length > 0 && (
                                            <div className="gcm-section">
                                                <h3 className="gcm-section-title">
                                                    <AlertTriangle
                                                        size={16}
                                                        aria-hidden="true"
                                                    />
                                                    Quantity conflicts
                                                </h3>
                                                <ul className="gcm-conflict-list">
                                                    {conflicts.map(
                                                        (conflict, index) => (
                                                            <li
                                                                key={`${conflict.productId}-${index}`}
                                                                className="gcm-conflict"
                                                            >
                                                                <span>
                                                                    {
                                                                        conflictName(
                                                                            conflict.productId
                                                                        )
                                                                    }
                                                                </span>
                                                                <span className="gcm-muted">
                                                                    Guest{' '}
                                                                    {
                                                                        conflict.guestQuantity
                                                                    }{' '}
                                                                    + yours{' '}
                                                                    {
                                                                        conflict.customerQuantity
                                                                    }{' '}
                                                                    →{' '}
                                                                    {
                                                                        conflict.mergedQuantity
                                                                    }{' '}
                                                                    allowed
                                                                    {
                                                                        conflict.overflowQuantity >
                                                                        0
                                                                            ? `, +${conflict.overflowQuantity} preserved as overflow`
                                                                            : ''
                                                                    }
                                                                </span>
                                                            </li>
                                                        )
                                                    )}
                                                </ul>
                                            </div>
                                        )}

                                        {(summary?.totalOverflowQuantity > 0 ||
                                            summary?.unresolvedLineCount >
                                                0) && (
                                            <div className="gcm-caveats">
                                                {summary?.totalOverflowQuantity >
                                                    0 && (
                                                    <p>
                                                        {
                                                            summary.totalOverflowQuantity
                                                        }{' '}
                                                        unit(s) exceed the
                                                        99-unit cap and will
                                                        remain visible as
                                                        preserved overflow.
                                                    </p>
                                                )}
                                                {summary?.unresolvedLineCount >
                                                    0 && (
                                                    <p>
                                                        {
                                                            summary.unresolvedLineCount
                                                        }{' '}
                                                        legacy or unresolved
                                                        item(s) will be kept
                                                        verbatim and marked for
                                                        review.
                                                    </p>
                                                )}
                                            </div>
                                        )}
                                    </>
                                )}
                        </div>

                        <footer className="gcm-footer">
                            {status === 'success' ? (
                                <button
                                    type="button"
                                    className="gcm-confirm"
                                    onClick={handleClose}
                                >
                                    View my cart
                                    <ArrowRight
                                        size={18}
                                        aria-hidden="true"
                                    />
                                </button>
                            ) : (
                                <>
                                    <button
                                        type="button"
                                        ref={confirmButtonRef}
                                        className="gcm-confirm"
                                        onClick={handleConfirm}
                                        disabled={
                                            status !== 'ready' ||
                                            tooLarge ||
                                            !preview?.confirmationId
                                        }
                                    >
                                        {status === 'confirming' ? (
                                            <>
                                                <Loader2
                                                    size={18}
                                                    className="gcm-spin"
                                                    aria-hidden="true"
                                                />
                                                Restoring…
                                            </>
                                        ) : (
                                            <>
                                                Confirm and restore cart
                                                <ArrowRight
                                                    size={18}
                                                    aria-hidden="true"
                                                />
                                            </>
                                        )}
                                    </button>
                                    <button
                                        type="button"
                                        className="gcm-cancel"
                                        onClick={handleClose}
                                        disabled={status === 'confirming'}
                                    >
                                        Cancel / Not now
                                    </button>
                                </>
                            )}
                        </footer>
                </section>
            </div>
        )
    );
};

/**
 * Non-forcing discovery surface for the cart page. Shows only while a
 * signed-in customer still holds a claim; pressing it reopens the review
 * dialog. It never migrates anything by itself.
 */
export const GuestCartMigrationBanner = () => {
    const [, setRevision] = useState(0);

    useEffect(() => {
        const bump = () => setRevision((value) => value + 1);
        window.addEventListener(CLAIM_CHANGED_EVENT, bump);
        return () => window.removeEventListener(CLAIM_CHANGED_EVENT, bump);
    }, []);

    // Read the authoritative Firebase identity directly so this discovery
    // surface also works in hosts that do not wrap the cart page in
    // AuthProvider. CartPage re-renders when CartContext hydrates a new UID.
    const user = authProvider.getCurrentUser();
    const visible =
        isGuestCartClaimIntegrationEnabled() &&
        Boolean(user && user.isAnonymous !== true) &&
        Boolean(getStoredGuestCartClaimToken());

    if (!visible) return null;

    return (
        <div className="gcm-banner" role="status">
            <PackageCheck size={24} aria-hidden="true" />
            <div className="gcm-banner-copy">
                <strong>A guest cart is ready to restore</strong>
                <span>Review it before anything is merged.</span>
            </div>
            <button
                type="button"
                className="gcm-banner-btn"
                onClick={() =>
                    window.dispatchEvent(
                        new Event(GUEST_CART_CLAIM_OPEN_EVENT)
                    )
                }
            >
                Review guest cart
            </button>
        </div>
    );
};

export default GuestCartMigrationPrompt;
