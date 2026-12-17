import React from 'react';
import { render, screen, waitFor, fireEvent, cleanup, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

const authState = vi.hoisted(() => ({
  user: { uid: 'admin-1', email: 'admin@example.com', admin: true },
  isLoading: false,
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: authState.user,
    isLoading: authState.isLoading,
    openLogin: vi.fn(),
  }),
}));

const mocks = vi.hoisted(() => ({
  getDocs: vi.fn(),
  resolve: vi.fn(),
  receive: vi.fn(),
  inspect: vi.fn(),
  resolveCase: vi.fn(),
  loadRefund: vi.fn(),
  createRefund: vi.fn(),
  payRefund: vi.fn(),
  verifyRefund: vi.fn(),
  failRefund: vi.fn(),
}));

const mockStartAfter = vi.hoisted(() => vi.fn());

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  collection: vi.fn(() => 'returnRequests'),
  query: vi.fn((...args) => ({ args })),
  orderBy: vi.fn(() => 'orderBy'),
  limit: vi.fn(() => 'limit'),
  startAfter: (...args) => mockStartAfter(...args),
  getDocs: (...args) => mocks.getDocs(...args),
}));

vi.mock('../firebase/config.js', () => ({ app: {} }));

vi.mock('../data/returns', () => ({
  REASON_LABELS: { damaged: 'Item arrived damaged', incorrect: 'Incorrect item received' },
  REFUND_STATUS_LABELS: {
    pending: 'Pending - approved, not recorded as sent',
    paid: 'Paid - administrator recorded payment sent (not bank-verified)',
    verified: 'Verified - administrator confirmed customer receipt',
    failed: 'Failed - payment attempt failed',
  },
  formatRefundAmount: (n) =>
    Number.isSafeInteger(n) && n >= 0 ? `Rs ${n}` : 'Amount unavailable',
  resolveReturnRequest: (...args) => mocks.resolve(...args),
  receiveReturnRequest: (...args) => mocks.receive(...args),
  inspectReturnRequest: (...args) => mocks.inspect(...args),
  resolveReturnCase: (...args) => mocks.resolveCase(...args),
  loadRefundForCase: (...args) => mocks.loadRefund(...args),
  createRefundRecord: (...args) => mocks.createRefund(...args),
  markRefundPaid: (...args) => mocks.payRefund(...args),
  markRefundVerified: (...args) => mocks.verifyRefund(...args),
  markRefundFailed: (...args) => mocks.failRefund(...args),
}));

import AdminReturnsPage from './AdminReturnsPage';

const renderPage = () =>
  render(
    <MemoryRouter>
      <AdminReturnsPage />
    </MemoryRouter>
  );

const returnCase = (overrides = {}) => ({
  id: 'case-1',
  orderId: 'order-1',
  productName: 'Wheel A',
  quantity: 2,
  reason: 'damaged',
  resolutionPreference: 'refund',
  status: 'requested',
  windowEndsAt: { toDate: () => new Date('2026-06-09') },
  ...overrides,
});

const snapshot = (items) => ({
  docs: items.map((item) => ({ id: item.id, data: () => item })),
});

describe('AdminReturnsPage', () => {
  beforeEach(() => {
    authState.user = { uid: 'admin-1', email: 'admin@example.com', admin: true };
    authState.isLoading = false;
    for (const fn of Object.values(mocks)) {
      fn.mockReset();
      fn.mockResolvedValue({});
    }
    mocks.getDocs.mockResolvedValue(snapshot([]));
    mockStartAfter.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows a loading state while auth resolves', () => {
    authState.isLoading = true;
    renderPage();
    expect(screen.getByText(/Loading/i)).toBeTruthy();
  });

  it('denies non-admin users', () => {
    authState.user = { uid: 'user-1', email: 'user@example.com' };
    renderPage();
    expect(screen.getByText(/Access denied/i)).toBeTruthy();
  });

  it('asks unauthenticated visitors to sign in', () => {
    authState.user = null;
    renderPage();
    expect(screen.getByText(/Please sign in/i)).toBeTruthy();
  });

  it('shows the empty state', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText(/No return requests/i)).toBeTruthy());
  });

  it('shows a query error', async () => {
    mocks.getDocs.mockRejectedValue(new Error('Network error'));
    renderPage();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Network error/));
  });

  it('renders requests with order links and replacement pending wording', async () => {
    mocks.getDocs.mockResolvedValue(snapshot([
      returnCase({ id: 'c1', resolutionPreference: 'replacement' }),
      returnCase({ id: 'c2', status: 'rejected', orderId: 'order-2', productName: 'Wheel B' }),
    ]));
    renderPage();
    await waitFor(() => expect(screen.getByText('Wheel A')).toBeTruthy());
    expect(screen.getByRole('link', { name: 'order-1' }).getAttribute('href')).toBe('/admin/orders/order-1');
    expect(screen.getByText(/Replacement \(pending review\)/)).toBeTruthy();
    // Rejected case offers no further actions.
    expect(screen.getAllByText(/No actions/).length).toBe(1);
  });

  it('creates a refund record for a resolved refund_due case', async () => {
    mocks.getDocs.mockResolvedValue(snapshot([returnCase({
      id: 'case-1', status: 'resolved', resolution: { type: 'refund_due' },
      inspection: { quantityReceived: 1, condition: 'ok', resellable: false },
    })]));
    mocks.loadRefund.mockResolvedValue(null);
    renderPage();
    await waitFor(() => expect(screen.getByText('Wheel A')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Refund' }));
    await waitFor(() => expect(screen.getByText(/No refund record yet/i)).toBeTruthy());

    fireEvent.change(screen.getByLabelText(/^Reason$/i), { target: { value: 'Refund approved' } });
    fireEvent.click(screen.getByRole('button', { name: /Create refund record/i }));

    await waitFor(() =>
      expect(mocks.createRefund).toHaveBeenCalledWith({
        caseId: 'case-1',
        adminUid: 'admin-1',
        reason: 'Refund approved',
      })
    );
  });

  it('records a manual payment for a pending refund', async () => {
    mocks.getDocs.mockResolvedValue(snapshot([returnCase({
      id: 'case-1', status: 'resolved', resolution: { type: 'refund_due' },
      inspection: { quantityReceived: 1, condition: 'ok', resellable: false },
    })]));
    mocks.loadRefund.mockResolvedValue({
      status: 'pending', approvedAmountMinor: 29999, deliveryFeeRefundMinor: 0,
    });
    renderPage();
    await waitFor(() => expect(screen.getByText('Wheel A')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Refund' }));
    await waitFor(() => expect(screen.getByText(/not recorded as sent/i)).toBeTruthy());

    fireEvent.change(screen.getByLabelText(/^Reason$/i), { target: { value: 'Sent via bank' } });
    fireEvent.change(screen.getByLabelText(/Masked reference/i), { target: { value: '****1234' } });
    fireEvent.click(screen.getByRole('button', { name: /Record payment sent/i }));

    await waitFor(() =>
      expect(mocks.payRefund).toHaveBeenCalledWith({
        caseId: 'case-1',
        adminUid: 'admin-1',
        method: 'bank_transfer',
        referenceMasked: '****1234',
        reason: 'Sent via bank',
      })
    );
  });

  it('paginates with a document cursor', async () => {
    const many = Array.from({ length: 21 }, (_, i) =>
      returnCase({ id: `c-${i}`, productName: `Wheel ${i}` })
    );
    mocks.getDocs
      .mockResolvedValueOnce(snapshot(many))
      .mockResolvedValueOnce(snapshot(many.slice(20)));
    mockStartAfter.mockClear();

    renderPage();
    await waitFor(() => expect(screen.getByText('Wheel 0')).toBeTruthy());
    // 21 docs returned: only 20 displayed, Next enabled.
    expect(screen.queryByText('Wheel 20')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    await waitFor(() => expect(mockStartAfter).toHaveBeenCalledTimes(1));
    expect(mockStartAfter.mock.calls[0][0].id).toBe('c-19');
    await waitFor(() => expect(screen.getByText('Wheel 20')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Next' }).disabled).toBe(true);
  });

  it('does not present a resolved case as financially complete', async () => {
    mocks.getDocs.mockResolvedValue(snapshot([
      returnCase({
        id: 'c-refund', status: 'resolved', productName: 'Refund Item',
        resolution: { type: 'refund_due' },
      }),
      returnCase({
        id: 'c-replacement', status: 'resolved', productName: 'Replacement Item',
        resolution: { type: 'replacement_pending' },
      }),
    ]));
    renderPage();
    await waitFor(() => expect(screen.getByText('Refund Item')).toBeTruthy());
    expect(screen.getByText(/Refund due - not paid/)).toBeTruthy();
    expect(screen.getByText(/Replacement pending - not fulfilled/)).toBeTruthy();
    expect(screen.getAllByText(/Resolved \(administrative\)/).length).toBe(2);
  });

  it('approves a request with the admin UID through the dialog', async () => {
    mocks.getDocs.mockResolvedValue(snapshot([returnCase()]));
    renderPage();
    await waitFor(() => expect(screen.getByText('Wheel A')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Approve return request/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    await waitFor(() =>
      expect(mocks.resolve).toHaveBeenCalledWith({
        caseId: 'case-1',
        status: 'approved',
        adminUid: 'admin-1',
        reason: '',
      })
    );
  });

  it('requires a non-empty reason to reject', async () => {
    mocks.getDocs.mockResolvedValue(snapshot([returnCase()]));
    renderPage();
    await waitFor(() => expect(screen.getByText('Wheel A')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));

    expect(within(dialog).getByRole('alert').textContent).toMatch(/reason is required/i);
    expect(mocks.resolve).not.toHaveBeenCalled();
  });

  it('rejects with the provided reason', async () => {
    mocks.getDocs.mockResolvedValue(snapshot([returnCase()]));
    renderPage();
    await waitFor(() => expect(screen.getByText('Wheel A')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Reason'), {
      target: { value: 'Item not eligible' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));

    await waitFor(() =>
      expect(mocks.resolve).toHaveBeenCalledWith({
        caseId: 'case-1',
        status: 'rejected',
        adminUid: 'admin-1',
        reason: 'Item not eligible',
      })
    );
  });

  it('does not resolve when the dialog is cancelled', async () => {
    mocks.getDocs.mockResolvedValue(snapshot([returnCase()]));
    renderPage();
    await waitFor(() => expect(screen.getByText('Wheel A')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.resolve).not.toHaveBeenCalled();
  });

  it('marks an approved case as received', async () => {
    mocks.getDocs.mockResolvedValue(snapshot([returnCase({ status: 'approved' })]));
    renderPage();
    await waitFor(() => expect(screen.getByText('Wheel A')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Mark received' }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark received' }));

    await waitFor(() =>
      expect(mocks.receive).toHaveBeenCalledWith({ caseId: 'case-1', adminUid: 'admin-1' })
    );
  });

  it('saves an inspection for a received case', async () => {
    mocks.getDocs.mockResolvedValue(snapshot([returnCase({ status: 'received' })]));
    renderPage();
    await waitFor(() => expect(screen.getByText('Wheel A')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Inspect' }));
    fireEvent.change(screen.getByLabelText(/Condition/i), { target: { value: 'Scratched' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save inspection' }));
    await waitFor(() =>
      expect(mocks.inspect).toHaveBeenCalledWith(expect.objectContaining({
        caseId: 'case-1',
        adminUid: 'admin-1',
        condition: 'Scratched',
      }))
    );
  });

  it('resolves an inspected case with the selected outcome', async () => {
    mocks.getDocs.mockResolvedValue(snapshot([returnCase({ status: 'inspected' })]));
    renderPage();
    await waitFor(() => expect(screen.getByText('Wheel A')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm resolution' }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Reason'), {
      target: { value: 'Inspection complete' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Resolve' }));

    await waitFor(() =>
      expect(mocks.resolveCase).toHaveBeenCalledWith(expect.objectContaining({
        caseId: 'case-1',
        adminUid: 'admin-1',
        resolutionType: 'refund_due',
        reason: 'Inspection complete',
      }))
    );
  });

  it('shows a resolution failure', async () => {
    mocks.getDocs.mockResolvedValue(snapshot([returnCase()]));
    mocks.resolve.mockRejectedValue(new Error('permission-denied'));
    renderPage();
    await waitFor(() => expect(screen.getByText('Wheel A')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toMatch(/permission-denied/)
    );
  });
});
