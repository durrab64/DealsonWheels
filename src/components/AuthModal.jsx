import React, { useEffect, useRef, useState } from 'react';
import { X, Mail, Lock, User, ArrowRight, Github } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import useDialogA11y from '../hooks/useDialogA11y';
import './AuthModal.css';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SAFE_RESET_MESSAGE =
    'If an account exists for that email, a password-reset link has been sent.';

const AuthModal = () => {
    const {
        isAuthModalOpen,
        closeAuthModal,
        authMode,
        setAuthMode,
        login,
        signup,
        resetPassword,
        isResettingPassword,
        resetMessage
    } = useAuth();

    const [formData, setFormData] = useState({
        name: '',
        email: '',
        password: ''
    });

    const [isLoading, setIsLoading] = useState(false);
    const [errorMessage, setErrorMessage] = useState('');
    const [isForgotPassword, setIsForgotPassword] = useState(false);
    const [forgotError, setForgotError] = useState('');
    const [resetSubmitted, setResetSubmitted] = useState(false);

    const emailInputRef = useRef(null);

    const handleClose = () => {
        setErrorMessage('');
        setForgotError('');
        setResetSubmitted(false);
        setIsForgotPassword(false);
        closeAuthModal();
    };

    // Move focus to the email field when entering or leaving the reset view.
    // The dialog hook handles focus when the modal first opens.
    useEffect(() => {
        if (!isAuthModalOpen) return undefined;
        const focusTimer = window.setTimeout(() => {
            emailInputRef.current?.focus();
        }, 0);
        return () => window.clearTimeout(focusTimer);
    }, [isAuthModalOpen, isForgotPassword]);

    const dialogRef = useDialogA11y(isAuthModalOpen, handleClose, {
        initialFocusRef: emailInputRef
    });

    const handleSubmit = async (e) => {
        e.preventDefault();
        setErrorMessage('');
        setIsLoading(true);
        try {
            if (authMode === 'login') {
                await login(formData.email, formData.password);
            } else {
                await signup(formData.name, formData.email, formData.password);
            }
        } catch (error) {
            console.error('Auth error:', error);
            setErrorMessage(error?.message || 'Something went wrong. Please try again.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleForgotSubmit = async (e) => {
        e.preventDefault();
        setForgotError('');
        setResetSubmitted(false);

        const email = formData.email.trim();
        if (!email) {
            setForgotError('Enter your email address.');
            return;
        }
        if (!EMAIL_PATTERN.test(email)) {
            setForgotError('Enter a valid email address, such as name@example.com.');
            return;
        }

        try {
            await resetPassword(email);
        } catch {
            // The context already normalizes failures to the same safe message.
        } finally {
            setResetSubmitted(true);
        }
    };

    const handleChange = (e) => {
        setFormData({ ...formData, [e.target.name]: e.target.value });
        if (e.target.name === 'email' && isForgotPassword) {
            setForgotError('');
            setResetSubmitted(false);
        }
    };

    const handleSwitchMode = () => {
        setErrorMessage('');
        setForgotError('');
        setResetSubmitted(false);
        setIsForgotPassword(false);
        setAuthMode(authMode === 'login' ? 'signup' : 'login');
    };

    const handleForgotPassword = () => {
        setErrorMessage('');
        setForgotError('');
        setResetSubmitted(false);
        setAuthMode('login');
        setIsForgotPassword(true);
    };

    const handleBackToLogin = () => {
        setErrorMessage('');
        setForgotError('');
        setResetSubmitted(false);
        setAuthMode('login');
        setIsForgotPassword(false);
    };

    return (
        <AnimatePresence>
            {isAuthModalOpen && (
                <>
                    {/* Backdrop */}
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={(e) => {
                            if (e.target === e.currentTarget) handleClose();
                        }}
                        className="auth-backdrop"
                    >
                        {/* Modal */}
                        <motion.div
                            ref={dialogRef}
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby="auth-modal-title"
                            aria-describedby="auth-modal-subtitle"
                            tabIndex={-1}
                            initial={{ opacity: 0, scale: 0.95, y: 20 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.95, y: 20 }}
                            className="auth-modal"
                        >
                            <button
                                type="button"
                                onClick={handleClose}
                                className="auth-close-btn"
                                aria-label="Close authentication dialog"
                            >
                                <X size={20} aria-hidden="true" />
                            </button>

                            <div className="auth-content">
                                <div className="auth-header">
                                    <h2 id="auth-modal-title" className="auth-title">
                                        {isForgotPassword
                                            ? 'Reset Password'
                                            : authMode === 'login'
                                                ? 'Welcome Back'
                                                : 'Create Account'}
                                    </h2>
                                    <p id="auth-modal-subtitle" className="auth-subtitle">
                                        {isForgotPassword
                                            ? "Enter your account email and we'll send a secure reset link."
                                            : authMode === 'login'
                                                ? 'Enter your credentials to access your account'
                                                : 'Join us to get the best deals on car parts'}
                                    </p>
                                </div>

                                {isForgotPassword ? (
                                    <form
                                        onSubmit={handleForgotSubmit}
                                        className="auth-form"
                                        noValidate
                                        aria-busy={isResettingPassword}
                                    >
                                        <div className="auth-field">
                                            <label className="auth-label" htmlFor="auth-forgot-email">
                                                Email Address
                                            </label>
                                            <div className="auth-input-wrapper">
                                                <Mail className="auth-icon" size={18} aria-hidden="true" />
                                                <input
                                                    ref={emailInputRef}
                                                    id="auth-forgot-email"
                                                    type="email"
                                                    name="email"
                                                    value={formData.email}
                                                    onChange={handleChange}
                                                    placeholder="john@example.com"
                                                    className="auth-input"
                                                    autoComplete="email"
                                                    required
                                                    aria-invalid={forgotError ? 'true' : undefined}
                                                    aria-describedby={forgotError ? 'auth-forgot-error' : undefined}
                                                />
                                            </div>
                                        </div>

                                        {forgotError && (
                                            <p id="auth-forgot-error" className="auth-error" role="alert">
                                                {forgotError}
                                            </p>
                                        )}

                                        {!forgotError && resetSubmitted && (
                                            <p className="auth-success" role="status">
                                                {resetMessage || SAFE_RESET_MESSAGE}
                                            </p>
                                        )}

                                        <button
                                            type="submit"
                                            disabled={isResettingPassword}
                                            className="auth-submit-btn"
                                            aria-label={isResettingPassword ? 'Sending reset link' : undefined}
                                        >
                                            {isResettingPassword ? (
                                                <div className="spinner" aria-hidden="true" />
                                            ) : (
                                                <>
                                                    Send Reset Link
                                                    <ArrowRight size={18} aria-hidden="true" />
                                                </>
                                            )}
                                        </button>
                                    </form>
                                ) : (
                                    <form onSubmit={handleSubmit} className="auth-form">
                                        {authMode === 'signup' && (
                                            <div className="auth-field">
                                                <label className="auth-label" htmlFor="auth-name">Full Name</label>
                                                <div className="auth-input-wrapper">
                                                    <User className="auth-icon" size={18} aria-hidden="true" />
                                                    <input
                                                        id="auth-name"
                                                        type="text"
                                                        name="name"
                                                        value={formData.name}
                                                        onChange={handleChange}
                                                        placeholder="John Doe"
                                                        className="auth-input"
                                                        autoComplete="name"
                                                        required
                                                    />
                                                </div>
                                            </div>
                                        )}
    
                                        <div className="auth-field">
                                            <label className="auth-label" htmlFor="auth-email">Email Address</label>
                                            <div className="auth-input-wrapper">
                                                <Mail className="auth-icon" size={18} aria-hidden="true" />
                                                <input
                                                    ref={emailInputRef}
                                                    id="auth-email"
                                                    type="email"
                                                    name="email"
                                                    value={formData.email}
                                                    onChange={handleChange}
                                                    placeholder="john@example.com"
                                                    className="auth-input"
                                                    autoComplete="email"
                                                    required
                                                />
                                            </div>
                                        </div>
    
                                        <div className="auth-field">
                                            <label className="auth-label" htmlFor="auth-password">Password</label>
                                            <div className="auth-input-wrapper">
                                                <Lock className="auth-icon" size={18} aria-hidden="true" />
                                                <input
                                                    id="auth-password"
                                                    type="password"
                                                    name="password"
                                                    value={formData.password}
                                                    onChange={handleChange}
                                                    placeholder="••••••••"
                                                    className="auth-input"
                                                    autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                                                    required
                                                />
                                            </div>
                                        </div>
    
                                        {authMode === 'login' && (
                                            <div className="auth-forgot-row">
                                                <button
                                                    type="button"
                                                    onClick={handleForgotPassword}
                                                    className="auth-forgot-btn"
                                                >
                                                    Forgot password?
                                                </button>
                                            </div>
                                        )}
    
                                        {errorMessage && (
                                            <p className="auth-error" role="alert">
                                                {errorMessage}
                                            </p>
                                        )}
    
                                        <button
                                            type="submit"
                                            disabled={isLoading}
                                            className="auth-submit-btn"
                                        >
                                            {isLoading ? (
                                                <div className="spinner" aria-label="Signing in" />
                                            ) : (
                                                <>
                                                    {authMode === 'login' ? 'Sign In' : 'Create Account'}
                                                    <ArrowRight size={18} aria-hidden="true" />
                                                </>
                                            )}
                                        </button>
                                    </form>
                                )}

                                {isForgotPassword ? (
                                    <div className="auth-footer">
                                        <p className="auth-footer-text">
                                            Remember your password?{' '}
                                            <button
                                                type="button"
                                                onClick={handleBackToLogin}
                                                className="auth-switch-btn"
                                            >
                                                Back to login
                                            </button>
                                        </p>
                                    </div>
                                ) : (
                                    <>
                                        <div className="auth-divider">
                                            <div className="divider-line" />
                                            <span className="divider-text">OR</span>
                                            <div className="divider-line" />
                                        </div>

                                        <button
                                            type="button"
                                            className="auth-github-btn"
                                            disabled
                                            aria-describedby="auth-github-note"
                                        >
                                            <Github size={20} aria-hidden="true" />
                                            <span>Continue with GitHub</span>
                                            <span id="auth-github-note" className="auth-coming-soon">Coming soon</span>
                                        </button>

                                        <div className="auth-footer">
                                            <p className="auth-footer-text">
                                                {authMode === 'login' ? "Don't have an account? " : "Already have an account? "}
                                                <button
                                                    type="button"
                                                    onClick={handleSwitchMode}
                                                    className="auth-switch-btn"
                                                >
                                                    {authMode === 'login' ? 'Sign up' : 'Log in'}
                                                </button>
                                            </p>
                                        </div>
                                    </>
                                )}
                            </div>
                        </motion.div>
                    </motion.div>
                </>
            )}
        </AnimatePresence>
    );
};

export default AuthModal;
