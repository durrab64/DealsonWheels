import React from 'react'
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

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
    Promise.resolve().then(() => cb(null));
    return () => {};
  }),
  sendPasswordResetEmail: vi.fn(() => Promise.resolve()),
}))

vi.mock('../data/guestCartClaim.js', () => ({
  isGuestCartClaimIntegrationEnabled: vi.fn(() => false),
  hasUsableStoredGuestCartClaim: vi.fn(() => false),
  requestGuestCartClaim: vi.fn(),
}))

import { AuthProvider, useAuth } from './AuthContext'
import { authProvider } from '../data/compose.js'

const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>
const renderAuth = () => renderHook(() => useAuth(), { wrapper })

const settle = async () => {
  await act(async () => { await Promise.resolve() })
}

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('AuthContext admin claim exposure', () => {
  it('exposes admin: true when the ID token carries the admin claim', async () => {
    vi.spyOn(authProvider, 'login').mockResolvedValue({
      uid: 'admin-1',
      name: 'Admin',
      email: 'admin@example.com',
      isAnonymous: false,
      getIdTokenResult: async () => ({ claims: { admin: true } }),
    })
    vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue(null)

    const { result } = renderAuth()
    await settle()

    await act(async () => {
      await result.current.login('admin@example.com', 'password123')
    })

    expect(result.current.user.admin).toBe(true)
    expect(result.current.user.token.admin).toBe(true)
  })

  it('exposes admin: false when no admin claim is present', async () => {
    vi.spyOn(authProvider, 'login').mockResolvedValue({
      uid: 'cust-1',
      name: 'Customer',
      email: 'cust@example.com',
      isAnonymous: false,
      getIdTokenResult: async () => ({ claims: {} }),
    })
    vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue(null)

    const { result } = renderAuth()
    await settle()

    await act(async () => {
      await result.current.login('cust@example.com', 'password123')
    })

    expect(result.current.user.admin).toBe(false)
    expect(result.current.user.token.admin).toBe(false)
  })

  it('defaults to admin: false when claims cannot be read', async () => {
    vi.spyOn(authProvider, 'login').mockResolvedValue({
      uid: 'cust-2',
      name: 'Customer',
      email: 'cust2@example.com',
      isAnonymous: false,
      getIdTokenResult: async () => { throw new Error('offline') },
    })
    vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue(null)

    const { result } = renderAuth()
    await settle()

    await act(async () => {
      await result.current.login('cust2@example.com', 'password123')
    })

    expect(result.current.user.admin).toBe(false)
  })
})
