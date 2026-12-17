import React, { useRef } from 'react';
import useDialogA11y from '../hooks/useDialogA11y';
import './ConfirmDialog.css';

/**
 * Accessible confirmation dialog - replaces `window.confirm`.
 *
 * - Focus moves to the confirm button, Tab is trapped, Escape cancels and
 *   focus is restored on close (`useDialogA11y`).
 * - `busy` disables both actions to prevent duplicate submissions.
 * - Cancel is always side-effect free.
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {string} props.title
 * @param {React.ReactNode} [props.message]
 * @param {string} [props.confirmLabel]
 * @param {string} [props.cancelLabel]
 * @param {() => void} [props.onConfirm]
 * @param {() => void} [props.onCancel]
 * @param {boolean} [props.busy]
 * @param {boolean} [props.danger]
 * @param {React.ReactNode} [props.children]
 */
const ConfirmDialog = ({
    open,
    title,
    message,
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    onConfirm,
    onCancel,
    busy = false,
    danger = false,
    children,
}) => {
    const confirmRef = useRef(null);
    const dialogRef = useDialogA11y(
        open,
        () => {
            if (!busy) onCancel?.();
        },
        { initialFocusRef: confirmRef }
    );

    if (!open) return null;

    return (
        <div className="confirm-dialog-backdrop">
            <div
                className="confirm-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="confirm-dialog-title"
                ref={dialogRef}
            >
                <h2 id="confirm-dialog-title">{title}</h2>
                {message && <div className="confirm-dialog-message">{message}</div>}
                {children}
                <div className="confirm-dialog-actions">
                    <button
                        ref={confirmRef}
                        type="button"
                        onClick={onConfirm}
                        disabled={busy}
                        className={danger ? 'confirm-dialog-danger' : ''}
                    >
                        {busy ? 'Working...' : confirmLabel}
                    </button>
                    <button type="button" onClick={onCancel} disabled={busy}>
                        {cancelLabel}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default ConfirmDialog;
