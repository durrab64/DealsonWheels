import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
    auth: { user: { id: 'cust-1', isAnonymous: false } },
    refreshCart: vi.fn(),
    enabled: true,
    storedToken: 'claim-1.secret-value',
    fetchPreview: vi.fn(),
    confirm: vi.fn(),
}));

vi.mock('../context/AuthContext', () => ({
    useAuth: () => h.auth,
}));

vi.mock('../context/CartContext', () => ({
    useCart: () => ({ refreshCart: h.refreshCart }),
}));

vi.mock('../data/compose.js', () => ({
    authProvider: {
        getCurrentUser: () => h.auth.user,
    },
}));

vi.mock('../data/guestCartClaim.js', () => ({
    isGuestCartClaimIntegrationEnabled: () => h.enabled,
    getStoredGuestCartClaimToken: () => h.storedToken,
    fetchGuestCartMigrationPreview: h.fetchPreview,
    confirmGuestCartMigration: h.confirm,
}));

import GuestCartMigrationPrompt, {
    GuestCartMigrationBanner,
} from './GuestCartMigrationPrompt';

const serverPreview = {
    ok: true,
    confirmationId: 'conf-1',
    summary: {
        guestItemCount: 2,
        customerItemCount: 2,
        mergedItemCount: 4,
        conflictCount: 1,
        totalOverflowQuantity: 21,
        unresolvedLineCount: 1,
        resolvedLineCount: 3,
        preservedLegacyCount: 1,
        discardedGuestItemCount: 0,
    },
    conflicts: [
        {
            type: 'quantity-conflict',
            productId: 'prod-a',
            guestQuantity: 60,
            customerQuantity: 60,
            mergedQuantity: 99,
            overflowQuantity: 21,
        },
    ],
    itemSummaries: [
        {
            id: 'prod-a',
            name: 'Forged Alloy Wheels',
            quantity: 99,
            overflowQuantity: 21,
            guestQuantity: 60,
            customerQuantity: 60,
            unitPrice: { currency: 'PKR', amountMinor: 2999900 },
            legacyPrice: null,
            priceStatus: 'resolved',
            source: 'catalog',
            origin: 'both',
        },
        {
            id: 'prod-b',
            name: 'Customer Chrome Rims',
            quantity: 1,
            overflowQuantity: 0,
            guestQuantity: 0,
            customerQuantity: 1,
            unitPrice: { currency: 'PKR', amountMinor: 5099900 },
            legacyPrice: null,
            priceStatus: 'resolved',
            source: 'catalog',
            origin: 'customer',
        },
        {
            id: '__legacy__guest__1',
            name: 'Legacy Wheel Set',
            quantity: 1,
            overflowQuantity: 0,
            guestQuantity: 1,
            customerQuantity: 0,
            unitPrice: null,
            legacyPrice: '$1,200.50',
            priceStatus: 'unsupported-currency',
            source: 'legacy',
            origin: 'guest',
        },
    ],
    sessionExpiresAt: Date.now() + 10 * 60 * 1000,
    writeCount: 11,
    writeLimit: 450,
    tooLarge: false,
};

const openDialog = async () => {
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => {
        expect(h.fetchPreview).toHaveBeenCalled();
    });
    return dialog;
};

beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    h.auth = { user: { id: 'cust-1', isAnonymous: false } };
    h.enabled = true;
    h.storedToken = 'claim-1.secret-value';
    h.fetchPreview.mockReset();
    h.confirm.mockReset();
    h.refreshCart.mockReset();
    h.fetchPreview.mockResolvedValue(serverPreview);
    h.confirm.mockImplementation(async () => {
        h.storedToken = null;
        return { ok: true, migrationId: 'mig-1' };
    });
    h.refreshCart.mockResolvedValue([]);
});

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

describe('GuestCartMigrationPrompt', () => {
    it('shows the trusted server preview, conflicts, overflow and unresolved legacy items', async () => {
        render(<GuestCartMigrationPrompt />);
        await openDialog();

        expect(screen.getByText('No merge has happened yet.')).toBeTruthy();
        expect(screen.getAllByText('Forged Alloy Wheels').length).toBeGreaterThan(0);
        expect(screen.getByText('Customer Chrome Rims')).toBeTruthy();
        expect(screen.getByText('Legacy Wheel Set')).toBeTruthy();
        expect(screen.getByText('+21 beyond the 99-unit cap (preserved)')).toBeTruthy();
        expect(screen.getByText('Unresolved legacy price')).toBeTruthy();
        expect(screen.getByText('Quantity conflicts')).toBeTruthy();
        expect(
            screen.getByText(/Guest 60 \+ yours 60 → 99 allowed, \+21 preserved as overflow/)
        ).toBeTruthy();
        expect(
            screen.getByRole('button', { name: /Confirm and restore cart/i })
        ).toBeTruthy();
        expect(
            screen.getByRole('button', { name: /Cancel \/ Not now/i })
        ).toBeTruthy();
    });

    it('does not prompt when no claim is stored', async () => {
        h.storedToken = null;
        render(<GuestCartMigrationPrompt />);

        await waitFor(() => {
            expect(h.fetchPreview).not.toHaveBeenCalled();
        });
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('does nothing when the integration is disabled', async () => {
        h.enabled = false;
        render(<GuestCartMigrationPrompt />);

        await waitFor(() => {
            expect(h.fetchPreview).not.toHaveBeenCalled();
        });
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('does not prompt anonymous guests', async () => {
        h.auth = { user: { id: 'anon-1', isAnonymous: true } };
        render(<GuestCartMigrationPrompt />);

        await waitFor(() => {
            expect(h.fetchPreview).not.toHaveBeenCalled();
        });
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('cancel does not migrate or clear the claim', async () => {
        const user = userEvent.setup();
        render(<GuestCartMigrationPrompt />);
        await openDialog();

        await user.click(screen.getByRole('button', { name: /Cancel \/ Not now/i }));

        expect(h.confirm).not.toHaveBeenCalled();
        expect(h.refreshCart).not.toHaveBeenCalled();
        expect(h.storedToken).toBe('claim-1.secret-value');
        await waitFor(() => {
            expect(screen.queryByRole('dialog')).toBeNull();
        });
        expect(sessionStorage.getItem('cart:guest-claim-prompt-dismissed')).toBe('1');
    });

    it('confirms with the server-issued confirmationId, refreshes the cart and clears the token only on success', async () => {
        const user = userEvent.setup();
        render(<GuestCartMigrationPrompt />);
        await openDialog();

        await user.click(
            screen.getByRole('button', { name: /Confirm and restore cart/i })
        );

        await waitFor(() => {
            expect(h.confirm).toHaveBeenCalledWith(
                expect.anything(),
                'conf-1'
            );
        });
        await waitFor(() => {
            expect(h.refreshCart).toHaveBeenCalledTimes(1);
        });
        expect(
            await screen.findByText(/Guest cart restored/i)
        ).toBeTruthy();
        expect(h.storedToken).toBeNull();
    });

    it('blocks duplicate confirmation clicks while the first request is in flight', async () => {
        let resolveConfirm;
        h.confirm.mockReturnValue(
            new Promise((resolve) => {
                resolveConfirm = resolve;
            })
        );

        render(<GuestCartMigrationPrompt />);
        await openDialog();

        const confirmButton = screen.getByRole('button', {
            name: /Confirm and restore cart/i,
        });
        fireEvent.click(confirmButton);
        fireEvent.click(confirmButton);
        fireEvent.click(confirmButton);

        expect(h.confirm).toHaveBeenCalledTimes(1);

        await act(async () => {
            resolveConfirm({ ok: true, migrationId: 'mig-1' });
        });

        await waitFor(() => {
            expect(h.refreshCart).toHaveBeenCalledTimes(1);
        });
        expect(h.confirm).toHaveBeenCalledTimes(1);
    });

    it('an expired confirmation preserves the claim and shows a clear recovery message', async () => {
        h.confirm.mockRejectedValue(new Error('claim-expired'));
        const user = userEvent.setup();

        render(<GuestCartMigrationPrompt />);
        await openDialog();

        await user.click(
            screen.getByRole('button', { name: /Confirm and restore cart/i })
        );

        const alert = await screen.findByRole('alert');
        expect(alert.textContent).toContain('This guest cart has expired');
        expect(h.refreshCart).not.toHaveBeenCalled();
        // The claim is NOT cleared on failure.
        expect(h.storedToken).toBe('claim-1.secret-value');
    });

    it('an invalid confirmation session offers a safe preview refresh', async () => {
        h.confirm.mockRejectedValue(new Error('migration-session-invalid'));
        const user = userEvent.setup();

        render(<GuestCartMigrationPrompt />);
        await openDialog();
        const callsBefore = h.fetchPreview.mock.calls.length;

        await user.click(
            screen.getByRole('button', { name: /Confirm and restore cart/i })
        );
        await screen.findByRole('alert');

        await user.click(screen.getByRole('button', { name: /Refresh preview/i }));
        await waitFor(() => {
            expect(h.fetchPreview.mock.calls.length).toBe(callsBefore + 1);
        });
        expect(h.storedToken).toBe('claim-1.secret-value');
    });

    it('shows an actionable, non-truncating error for oversized carts', async () => {
        h.fetchPreview.mockResolvedValue({
            ...serverPreview,
            tooLarge: true,
            writeCount: 900,
        });

        render(<GuestCartMigrationPrompt />);
        await openDialog();

        expect(
            screen.getAllByText(/too large to migrate safely/i).length
        ).toBeGreaterThan(0);
        expect(
            screen.getByRole('button', { name: /Confirm and restore cart/i })
                .disabled
        ).toBe(true);
    });

    it('has accessible loading and error states', async () => {
        let rejectPreview;
        h.fetchPreview.mockReturnValue(
            new Promise((_resolve, reject) => {
                rejectPreview = reject;
            })
        );

        render(<GuestCartMigrationPrompt />);
        expect(
            await screen.findByText(/Preparing your guest cart preview/i)
        ).toBeTruthy();
        expect(screen.getByRole('status')).toBeTruthy();

        await act(async () => {
            rejectPreview(new Error('claim-expired'));
        });

        const alert = await screen.findByRole('alert');
        expect(alert.getAttribute('role')).toBe('alert');
    });
});

describe('GuestCartMigrationBanner', () => {
    it('is discoverable only while a customer still holds a claim', async () => {
        const { rerender } = render(<GuestCartMigrationBanner />);

        expect(
            screen.getByRole('button', { name: /Review guest cart/i })
        ).toBeTruthy();

        h.storedToken = null;
        rerender(<GuestCartMigrationBanner />);

        expect(screen.queryByRole('button', { name: /Review guest cart/i })).toBeNull();
    });

    it('opens the review dialog without migrating anything', async () => {
        sessionStorage.setItem('cart:guest-claim-prompt-dismissed', '1');
        const user = userEvent.setup();

        render(
            <>
                <GuestCartMigrationBanner />
                <GuestCartMigrationPrompt />
            </>
        );

        // Auto-open is suppressed by the session dismissal; the banner is the
        // explicit discoverability path.
        expect(h.fetchPreview).not.toHaveBeenCalled();
        await user.click(
            screen.getByRole('button', { name: /Review guest cart/i })
        );

        await waitFor(() => {
            expect(h.fetchPreview).toHaveBeenCalledTimes(1);
        });
        await screen.findByRole('dialog');
        expect(h.confirm).not.toHaveBeenCalled();
    });
});
