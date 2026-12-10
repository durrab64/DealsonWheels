import React from 'react'

vi.mock('firebase/app', () => ({
  initializeApp: vi.fn(() => ({})),
}))

vi.mock('firebase/auth', () => ({
  getAuth: vi.fn(() => ({})),
  signInAnonymously: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  signOut: vi.fn(() => Promise.resolve()),
  linkWithCredential: vi.fn(),
  EmailAuthProvider: { credential: vi.fn() },
  onAuthStateChanged: vi.fn((_auth, cb) => {
    Promise.resolve().then(() => cb(null))
    return () => {}
  }),
  sendPasswordResetEmail: vi.fn(() => Promise.resolve()),
}))

import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sendPasswordResetEmail } from 'firebase/auth'
import { AuthProvider, useAuth } from '../context/AuthContext'
import { authProvider } from '../data/compose.js'
import { GUEST_HANDOFF_KEY } from '../data/cartStorage'
import AuthModal from './AuthModal'

const SAFE_RESET_MESSAGE =
  'If an account exists for that email, a password-reset link has been sent.'

const Harness = () => {
  const { openLogin, user } = useAuth()

  return (
    <>
      <button type="button" onClick={openLogin}>
        Open login
      </button>
      <span data-testid="auth-user">
        {user ? user.email || 'anonymous' : 'signed-out'}
      </span>
      <AuthModal />
    </>
  )
}

const renderModal = () =>
  render(
    <AuthProvider>
      <Harness />
    </AuthProvider>
  )

const openLoginModal = async () => {
  renderModal()
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Open login' }))
  await screen.findByRole('heading', { name: 'Welcome Back' })
  return user
}

const openForgotPassword = async (user) => {
  await user.click(screen.getByRole('button', { name: 'Forgot password?' }))
  await screen.findByRole('heading', { name: 'Reset Password' })
}

const sendResetSpy = () => vi.mocked(sendPasswordResetEmail)

beforeEach(() => {
  localStorage.clear()
  sendResetSpy().mockReset()
  sendResetSpy().mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('AuthModal forgot password', () => {
  it('shows a visible Forgot password entry point in login mode', async () => {
    await openLoginModal()

    expect(
      screen.getByRole('button', { name: 'Forgot password?' })
    ).toBeTruthy()
  })

  it('validates an empty or malformed email before requesting a reset', async () => {
    const user = await openLoginModal()
    await openForgotPassword(user)

    const submit = screen.getByRole('button', { name: 'Send Reset Link' })
    await user.click(submit)

    expect(screen.getByRole('alert').textContent).toBe(
      'Enter your email address.'
    )
    expect(sendResetSpy()).not.toHaveBeenCalled()

    const email = screen.getByLabelText('Email Address')
    await user.type(email, 'not-an-email')
    await user.click(submit)

    expect(email.getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByRole('alert').textContent).toMatch(
      /valid email address/i
    )
    expect(sendResetSpy()).not.toHaveBeenCalled()
  })

  it('invokes the existing reset method and shows the safe success message', async () => {
    const user = await openLoginModal()
    await openForgotPassword(user)

    await user.type(screen.getByLabelText('Email Address'), 'user@example.com')
    await user.click(screen.getByRole('button', { name: 'Send Reset Link' }))

    expect(sendResetSpy()).toHaveBeenCalledWith(
      expect.anything(),
      'user@example.com'
    )
    expect((await screen.findByRole('status')).textContent).toBe(
      SAFE_RESET_MESSAGE
    )
  })

  it('shows a loading state while the reset request is pending', async () => {
    let resolveReset
    sendResetSpy().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveReset = resolve
        })
    )

    const user = await openLoginModal()
    await openForgotPassword(user)
    await user.type(screen.getByLabelText('Email Address'), 'user@example.com')
    await user.click(screen.getByRole('button', { name: 'Send Reset Link' }))

    const loadingButton = screen.getByRole('button', {
      name: 'Sending reset link',
    })
    expect(loadingButton.disabled).toBe(true)
    expect(screen.queryByRole('status')).toBeNull()

    await act(async () => {
      resolveReset()
    })

    expect((await screen.findByRole('status')).textContent).toBe(
      SAFE_RESET_MESSAGE
    )
    expect(
      screen.getByRole('button', { name: 'Send Reset Link' }).disabled
    ).toBe(false)
  })

  it('uses the same non-enumerating message for success and failure', async () => {
    const user = await openLoginModal()
    await openForgotPassword(user)
    const email = screen.getByLabelText('Email Address')
    const submit = screen.getByRole('button', { name: 'Send Reset Link' })

    await user.type(email, 'user@example.com')
    await user.click(submit)
    expect((await screen.findByRole('status')).textContent).toBe(
      SAFE_RESET_MESSAGE
    )

    await user.clear(email)
    await user.type(email, 'missing@example.com')
    sendResetSpy().mockRejectedValueOnce(new Error('auth/user-not-found'))
    await user.click(submit)

    const message = await screen.findByRole('status')
    expect(message.textContent).toBe(SAFE_RESET_MESSAGE)
    expect(message.textContent).not.toMatch(/not found|auth\//i)
  })

  it('does not create an anonymous session or alter cart ownership', async () => {
    const cart = [{ id: 'wheel-1', name: 'Wheel', price: '$100', quantity: 1 }]
    const handoff = {
      schema: 'dealsonwheels.guest-cart-handoff',
      version: 1,
      state: 'bound',
      firebaseUid: 'anon-1',
      identityType: 'anonymous',
      items: cart,
      source: 'guest',
      createdAt: 1,
      updatedAt: 1,
    }
    localStorage.setItem('cart', JSON.stringify(cart))
    localStorage.setItem(GUEST_HANDOFF_KEY, JSON.stringify(handoff))

    const anonymousSpy = vi.spyOn(authProvider, 'signInAnonymously')

    const user = await openLoginModal()
    await openForgotPassword(user)
    await user.type(screen.getByLabelText('Email Address'), 'user@example.com')
    await user.click(screen.getByRole('button', { name: 'Send Reset Link' }))
    await screen.findByRole('status')

    expect(anonymousSpy).not.toHaveBeenCalled()
    expect(screen.getByTestId('auth-user').textContent).toBe('signed-out')
    expect(JSON.parse(localStorage.getItem('cart'))).toEqual(cart)
    expect(JSON.parse(localStorage.getItem(GUEST_HANDOFF_KEY))).toEqual(handoff)
  })

  it('returns to login and moves focus back to the email field', async () => {
    const user = await openLoginModal()
    await openForgotPassword(user)

    const forgotEmail = screen.getByLabelText('Email Address')
    await waitFor(() => expect(document.activeElement).toBe(forgotEmail))

    await user.click(screen.getByRole('button', { name: 'Back to login' }))

    await screen.findByRole('heading', { name: 'Welcome Back' })
    expect(screen.getByRole('button', { name: 'Sign In' })).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Forgot password?' })
    ).toBeTruthy()

    const loginEmail = screen.getByLabelText('Email Address')
    await waitFor(() => expect(document.activeElement).toBe(loginEmail))
  })

  it('keeps the existing signup switch working and hides reset entry there', async () => {
    const user = await openLoginModal()

    await user.click(screen.getByRole('button', { name: 'Sign up' }))

    await screen.findByRole('heading', { name: 'Create Account' })
    expect(screen.getByLabelText('Full Name')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Forgot password?' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Log in' }))

    await screen.findByRole('heading', { name: 'Welcome Back' })
    expect(
      screen.getByRole('button', { name: 'Forgot password?' })
    ).toBeTruthy()
  })
})
