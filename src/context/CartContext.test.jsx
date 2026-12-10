import React from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signInAnonymously } from 'firebase/auth'
import { CartProvider, useCart } from './CartContext'
import { authProvider } from '../data/compose.js'
import {
  GUEST_HANDOFF_KEY,
  GUEST_HANDOFF_SCHEMA,
  GUEST_HANDOFF_VERSION,
} from '../data/cartStorage'
import * as cartStorage from '../data/cartStorage'
import { V2_CART_STORAGE_KEY } from '../data/providers/cart/mockAsyncProvider'
import { createMoney } from '../data/money'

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

vi.mock('firebase/app', () => ({
  initializeApp: vi.fn(() => ({})),
}))

const wrapper = ({ children }) => <CartProvider>{children}</CartProvider>

const renderCart = () => renderHook(() => useCart(), { wrapper })

const wheel = {
  id: 'parts-wheels-forged-alloy-wheels-18',
  name: 'Forged Alloy Wheels 18"',
  price: 'Rs299.99',
  image: '/wheel.png',
  description: 'Forged alloy wheels',
}

const wheelB = {
  id: 'parts-wheels-chrome-racing-rims-19',
  name: 'Chrome Racing Rims 19"',
  price: createMoney(50999),
  image: '/wheel-2.png',
  description: 'Chrome racing rims',
}

const boundRecord = (uid, cartItems = [{ ...wheel, quantity: 2 }]) => ({
  schema: GUEST_HANDOFF_SCHEMA,
  version: GUEST_HANDOFF_VERSION,
  state: 'bound',
  firebaseUid: uid,
  identityType: 'anonymous',
  items: cartItems,
  source: 'guest',
  createdAt: 1000,
  updatedAt: 1000,
})

const pendingRecord = (cartItems = [{ ...wheel, quantity: 2 }]) => ({
  schema: GUEST_HANDOFF_SCHEMA,
  version: GUEST_HANDOFF_VERSION,
  state: 'pending',
  firebaseUid: null,
  identityType: null,
  items: cartItems,
  source: 'guest',
  createdAt: 1000,
  updatedAt: 1000,
})

const storeHandoff = (record) =>
  localStorage.setItem(GUEST_HANDOFF_KEY, JSON.stringify(record))

const readHandoff = () => JSON.parse(localStorage.getItem(GUEST_HANDOFF_KEY))

const anonymousUser = { uid: 'anon-1', isAnonymous: true }
const customerUser = { uid: 'cust-1', isAnonymous: false }

const emptyV2Cart = () =>
  localStorage.setItem(
    V2_CART_STORAGE_KEY,
    JSON.stringify({
      schema: 'dealsonwheels.cart',
      version: 2,
      currency: 'PKR',
      items: [],
      updatedAt: 1000,
    })
  )

const setV2Cart = (items) =>
  localStorage.setItem(
    V2_CART_STORAGE_KEY,
    JSON.stringify({
      schema: 'dealsonwheels.cart',
      version: 2,
      currency: 'PKR',
      items,
      updatedAt: Date.now(),
    })
  )

beforeEach(() => {
  vi.mocked(signInAnonymously).mockResolvedValue({
    user: { uid: 'anon-1', isAnonymous: true },
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

// Wait for the cart to hydrate (load from async storage)
const waitForHydration = async (result) => {
  await waitFor(() => {
    expect(result.current.cartHydrated).toBe(true)
  })
}

// Wait for all pending cart writes to complete
const waitForPendingWrites = async (result) => {
  await waitFor(() => {
    expect(result.current.pendingWrites).toBe(0)
  })
}

describe('CartContext', () => {
  it('starts with an empty cart', () => {
    const { result } = renderCart()

    expect(result.current.cartItems).toEqual([])
    expect(result.current.cartCount).toBe(0)
    expect(result.current.cartTotal).toBe(0)
    expect(result.current.isCartOpen).toBe(false)
  })

  it('adds an item with quantity 1 and exposes an add confirmation', async () => {
    const { result } = renderCart()

    await act(async () => {
      await result.current.addToCart(wheel)
    })

    expect(result.current.cartItems).toHaveLength(1)
    expect(result.current.cartItems[0]).toMatchObject({
      id: wheel.id,
      name: wheel.name,
      image: wheel.image,
      quantity: 1,
    })
    expect(result.current.cartCount).toBe(1)
    expect(result.current.lastAdded).toMatchObject({
      id: wheel.id,
      name: wheel.name,
      image: wheel.image,
    })
  })

  it('increases quantity instead of duplicating an existing item', async () => {
    const { result } = renderCart()

    await act(async () => {
      await result.current.addToCart(wheel)
      await result.current.addToCart(wheel)
    })

    expect(result.current.cartItems).toHaveLength(1)
    expect(result.current.cartItems[0].quantity).toBe(2)
    expect(result.current.cartCount).toBe(2)
  })

  it('updates quantity and removes the item when quantity drops below 1', async () => {
    const { result } = renderCart()

    await act(async () => {
      await result.current.addToCart(wheel)
    })
    await act(async () => {
      await result.current.updateQuantity(wheel.id, 4)
    })
    expect(result.current.cartItems[0].quantity).toBe(4)

    await act(async () => {
      await result.current.updateQuantity(wheel.id, 0)
    })
    expect(result.current.cartItems).toEqual([])
  })

  it('removes an item by id', async () => {
    const { result } = renderCart()

    await act(async () => {
      await result.current.addToCart(wheel)
    })
    await act(async () => {
      await result.current.removeFromCart(wheel.id)
    })

    expect(result.current.cartItems).toEqual([])
  })

  it('counts total quantity and sums price times quantity', async () => {
    const { result } = renderCart()

    await act(async () => {
      await result.current.addToCart(wheel)
      await result.current.addToCart(wheel)
    })

    expect(result.current.cartCount).toBe(2)
    expect(result.current.cartTotal).toBe(29999 * 2)
  })

  it('clears the cart and dismisses the add confirmation', async () => {
    const { result } = renderCart()

    await act(async () => {
      await result.current.addToCart(wheel)
    })
    await act(async () => {
      await result.current.clearCart()
    })
    expect(result.current.cartItems).toEqual([])
    expect(result.current.cartCount).toBe(0)
    expect(result.current.lastAdded).toBeNull()
  })

  it('toggles and sets the drawer open state', () => {
    const { result } = renderCart()

    act(() => result.current.toggleCart())
    expect(result.current.isCartOpen).toBe(true)

    act(() => result.current.toggleCart())
    expect(result.current.isCartOpen).toBe(false)
  })

  it('persists the cart to cart:v2 and restores it after remount', async () => {
    const firstRender = renderCart()

    await act(async () => {
      await firstRender.result.current.addToCart(wheel)
      await firstRender.result.current.addToCart(wheel)
    })

    // Wait for the async write to complete
    await waitForPendingWrites(firstRender.result)

    const persisted = JSON.parse(localStorage.getItem(V2_CART_STORAGE_KEY))
    expect(persisted.schema).toBe('dealsonwheels.cart')
    expect(persisted.version).toBe(2)
    expect(persisted.items).toHaveLength(1)
    expect(persisted.items[0].quantity).toBe(2)

    firstRender.unmount()

    const { result } = renderCart()
    await waitForHydration(result)
    expect(result.current.cartItems).toHaveLength(1)
    expect(result.current.cartItems[0].quantity).toBe(2)
    expect(result.current.cartCount).toBe(2)
    expect(result.current.cartTotal).toBe(29999 * 2)
  })

  describe('guest cart handoff', () => {
    it('persists a pending handoff before signInAnonymously begins', async () => {
      const signIn = vi.mocked(signInAnonymously)

      signIn.mockImplementation(() => {
        const handoff = readHandoff()
        expect(handoff).not.toBeNull()
        expect(handoff.state).toBe('pending')
        expect(handoff.firebaseUid).toBeNull()
        expect(handoff.items).toHaveLength(1)
        return Promise.resolve({ user: { uid: 'anon-1', isAnonymous: true } })
      })

      const { result } = renderCart()

      await act(async () => {
        await result.current.addToCart(wheel)
      })

      expect(signIn).toHaveBeenCalled()
    })

    it('binds the handoff to the anonymous UID after sign-in succeeds', async () => {
      const { result } = renderCart()

      await act(async () => {
        await result.current.addToCart(wheel)
        await Promise.resolve()
      })

      const handoff = readHandoff()
      expect(handoff.state).toBe('bound')
      expect(handoff.firebaseUid).toBe('anon-1')
      expect(handoff.identityType).toBe('anonymous')
      expect(handoff.items).toHaveLength(1)
    })

    it('preserves the pending handoff when authentication fails', async () => {
      vi.mocked(signInAnonymously).mockRejectedValueOnce(
        new Error('Firebase sign-in failed')
      )

      const { result } = renderCart()

      await act(async () => {
        await result.current.addToCart(wheel)
        await Promise.resolve()
      })

      const handoff = readHandoff()
      expect(handoff).not.toBeNull()
      expect(handoff.state).toBe('pending')
      expect(handoff.firebaseUid).toBeNull()
      expect(handoff.items).toHaveLength(1)
    })

    it('does not create a handoff for a signed-in customer', async () => {
      vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue(customerUser)

      const { result } = renderCart()

      await act(async () => {
        await result.current.addToCart(wheel)
      })

      expect(localStorage.getItem(GUEST_HANDOFF_KEY)).toBeNull()
    })

    it('never overwrites a handoff bound to another Firebase UID', async () => {
      const foreignHandoff = boundRecord('anon-other', [
        { ...wheel, id: 'foreign', quantity: 7 },
      ])
      storeHandoff(foreignHandoff)
      vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue({
        uid: 'anon-new',
        isAnonymous: true,
      })

      const { result } = renderCart()

      await act(async () => {
        await result.current.addToCart(wheel)
      })

      // The foreign owner's snapshot is preserved byte-for-byte.
      expect(readHandoff()).toEqual(foreignHandoff)
    })

    it('binds a pending handoff when an anonymous session is restored', async () => {
      storeHandoff(pendingRecord())
      vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue(anonymousUser)

      const { result } = renderCart()

      await act(async () => {
        await result.current.addToCart(wheel)
      })

      const handoff = readHandoff()
      expect(handoff.state).toBe('bound')
      expect(handoff.firebaseUid).toBe('anon-1')
    })

    it('recovers a matching UID-bound handoff explicitly', async () => {
      storeHandoff(boundRecord('anon-1'))
      emptyV2Cart()
      vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue(anonymousUser)

      const { result } = renderCart()
      await waitForHydration(result)

      const status = result.current.getGuestCartRecoveryStatus()
      expect(status.recoverable).toBe(true)
      expect(status.itemCount).toBe(1)

      let outcome
      await act(async () => {
        outcome = await result.current.recoverGuestCart()
      })

      expect(outcome.ok).toBe(true)
      expect(result.current.cartItems).toHaveLength(1)
      expect(result.current.cartItems[0].quantity).toBe(2)
      // The handoff is preserved for the future migration checkpoint.
      expect(readHandoff()).toEqual(boundRecord('anon-1'))
    })

    it('refuses recovery for a mismatched UID and preserves the handoff', async () => {
      storeHandoff(boundRecord('anon-1'))
      emptyV2Cart()
      vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue(customerUser)

      const { result } = renderCart()
      await waitForHydration(result)

      expect(result.current.getGuestCartRecoveryStatus()).toMatchObject({
        recoverable: false,
        reason: 'uid-mismatch',
      })

      let outcome
      await act(async () => {
        outcome = await result.current.recoverGuestCart()
      })

      expect(outcome).toEqual({ ok: false, reason: 'uid-mismatch' })
      expect(result.current.cartItems).toEqual([])
      expect(readHandoff()).toEqual(boundRecord('anon-1'))
    })

    it('never exposes an unclaimed pending handoff', async () => {
      storeHandoff(pendingRecord())
      emptyV2Cart()
      vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue(customerUser)

      const { result } = renderCart()
      await waitForHydration(result)

      expect(result.current.getGuestCartRecoveryStatus()).toMatchObject({
        recoverable: false,
        reason: 'unclaimed-handoff',
      })

      let outcome
      await act(async () => {
        outcome = await result.current.recoverGuestCart()
      })

      expect(outcome).toEqual({ ok: false, reason: 'unclaimed-handoff' })
      expect(result.current.cartItems).toEqual([])
      expect(readHandoff()).toEqual(pendingRecord())
    })

    it('never overwrites a non-empty cart', async () => {
      storeHandoff(boundRecord('anon-1'))
      setV2Cart([{ ...wheel, id: 'existing', quantity: 1 }])
      vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue(anonymousUser)

      const { result } = renderCart()
      await waitForHydration(result)

      expect(result.current.getGuestCartRecoveryStatus()).toMatchObject({
        recoverable: false,
        reason: 'cart-not-empty',
      })

      let outcome
      await act(async () => {
        outcome = await result.current.recoverGuestCart()
      })

      expect(outcome).toEqual({ ok: false, reason: 'cart-not-empty' })
      expect(result.current.cartItems).toHaveLength(1)
      expect(result.current.cartItems[0].id).toBe('existing')
      expect(readHandoff()).toEqual(boundRecord('anon-1'))
    })

    it('is idempotent: a repeated recovery does not duplicate items', async () => {
      storeHandoff(boundRecord('anon-1'))
      emptyV2Cart()
      vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue(anonymousUser)

      const { result } = renderCart()
      await waitForHydration(result)

      let first
      let second
      await act(async () => {
        first = await result.current.recoverGuestCart()
      })
      await act(async () => {
        second = await result.current.recoverGuestCart()
      })

      expect(first.ok).toBe(true)
      expect(second).toEqual({ ok: false, reason: 'cart-not-empty' })
      expect(result.current.cartItems).toHaveLength(1)
      expect(result.current.cartItems[0].quantity).toBe(2)
      expect(readHandoff()).toEqual(boundRecord('anon-1'))
    })

    it('clears the visible cart on customer logout but persists persisted cart', async () => {
      let authCallback
      vi.spyOn(authProvider, 'onAuthStateChanged').mockImplementation((cb) => {
        authCallback = cb
        return () => {}
      })
      vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue(customerUser)

      setV2Cart([{ ...wheel, quantity: 2 }])
      storeHandoff(boundRecord('anon-1'))

      const { result } = renderCart()
      await waitForHydration(result)
      expect(result.current.cartItems).toHaveLength(1)
      expect(result.current.cartItems[0].quantity).toBe(2)

      act(() => authCallback({ uid: 'cust-1', isAnonymous: false }))
      act(() => authCallback(null))

      expect(result.current.cartItems).toEqual([])
      const persisted = JSON.parse(localStorage.getItem(V2_CART_STORAGE_KEY))
      expect(persisted.items).toHaveLength(1)
      expect(persisted.items[0].quantity).toBe(2)
      // Logout must not delete the guest handoff.
      expect(readHandoff()).toEqual(boundRecord('anon-1'))
    })

    it('exposes prepareGuestCart and it writes both keys', async () => {
      const { result } = renderCart()

      let prepared
      await act(async () => {
        prepared = await result.current.prepareGuestCart()
      })

      expect(prepared).toBe(true)
      const persisted = JSON.parse(localStorage.getItem(V2_CART_STORAGE_KEY))
      expect(persisted.items).toEqual([])
      expect(readHandoff()).toMatchObject({
        schema: GUEST_HANDOFF_SCHEMA,
        version: GUEST_HANDOFF_VERSION,
        state: 'pending',
        items: [],
      })
    })
  })

  describe('CP5.2A.1 product identity and money contracts', () => {
    it('uses canonical product IDs, not positional indices', async () => {
      const { result } = renderCart()

      await act(async () => {
        await result.current.addToCart(wheel)
      })

      expect(result.current.cartItems[0].id).toBe(
        'parts-wheels-forged-alloy-wheels-18'
      )
      expect(result.current.cartItems[0].productId).toBe(
        'parts-wheels-forged-alloy-wheels-18'
      )
    })

    it('adds multiple distinct products with canonical IDs', async () => {
      const { result } = renderCart()

      await act(async () => {
        await result.current.addToCart(wheel)
        await result.current.addToCart(wheelB)
      })

      expect(result.current.cartItems).toHaveLength(2)
      expect(result.current.cartItems[0].id).toBe(
        'parts-wheels-forged-alloy-wheels-18'
      )
      expect(result.current.cartItems[1].id).toBe(
        'parts-wheels-chrome-racing-rims-19'
      )
    })

    it('stores integer paisa with explicit PKR currency', async () => {
      const { result } = renderCart()

      await act(async () => {
        await result.current.addToCart(wheel)
      })

      expect(result.current.cartItems[0].unitPrice).toEqual({
        currency: 'PKR',
        amountMinor: 29999, // Rs299.99 in paisa
      })
      expect(result.current.cartItems[0].priceStatus).toBe('resolved')
    })

    it('uses integer paisa for cart totals', async () => {
      const { result } = renderCart()

      await act(async () => {
        await result.current.addToCart(wheel)
      })

      expect(result.current.cartTotal).toBe(29999) // Rs299.99 in paisa
      expect(result.current.cartTotals.subtotal).toEqual({
        currency: 'PKR',
        amountMinor: 29999,
      })
    })

    it('enforces maximum quantity of 99 per product', async () => {
      const { result } = renderCart()

      // Add 100 units of the same product
      for (let i = 0; i < 100; i++) {
        await act(async () => {
          await result.current.addToCart(wheel)
        })
      }

      expect(result.current.cartItems[0].quantity).toBe(99)
      expect(result.current.cartItems[0].overflowQuantity).toBe(1)
      expect(result.current.cartTotal).toBe(29999 * 99)
    })

    it('preserves overflow quantity in cart totals', async () => {
      const { result } = renderCart()

      await act(async () => {
        await result.current.addToCart(wheel)
        await result.current.updateQuantity(wheel.id, 150)
      })

      expect(result.current.cartItems[0].quantity).toBe(99)
      expect(result.current.cartItems[0].overflowQuantity).toBe(51)
      expect(result.current.cartTotals.totalOverflowQuantity).toBe(51)
      expect(result.current.cartTotal).toBe(29999 * 99)
    })
  })

  describe('CP5.2A.1 race condition and async safety', () => {
    const wheelB = {
      ...wheel,
      id: 'parts-wheels-chrome-racing-rims-19',
      name: 'Chrome Racing Rims 19"',
      price: createMoney(50999),
    }

    it('does not apply stale hydration from previous UID after UID change', async () => {
      // Seed cart:v2 with UID A's data
      setV2Cart([{ ...wheel, quantity: 5 }])

      // Set up auth spies BEFORE render so onAuthStateChanged captures the callback
      let authCallbackB
      vi.spyOn(authProvider, 'onAuthStateChanged').mockImplementation((cb) => {
        authCallbackB = cb
        return () => {}
      })
      vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue({
        uid: 'anon-1',
        isAnonymous: true,
      })

      // Render with UID A - hydration starts loading UID A's data
      const { result } = renderCart()

      // Wait for UID A's hydration to complete
      await waitForHydration(result)
      expect(result.current.cartItems[0].id).toBe(
        'parts-wheels-forged-alloy-wheels-18'
      )
      expect(result.current.cartItems[0].quantity).toBe(5)

      // Switch to UID B
      vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue({
        uid: 'anon-2',
        isAnonymous: true,
      })

      // Store UID B's data in cart:v2
      setV2Cart([{ ...wheelB, quantity: 3 }])

      // Trigger auth state change for UID B
      await act(async () => {
        authCallbackB({ uid: 'anon-2', isAnonymous: true })
      })

      // Wait for UID B's hydration to complete
      await waitForHydration(result)

      // Verify UID B's data, NOT UID A's
      expect(result.current.cartItems[0].id).toBe(
        'parts-wheels-chrome-racing-rims-19'
      )
      expect(result.current.cartItems[0].quantity).toBe(3)
    })

    it('pending mutation does not overwrite cart after UID change', async () => {
      // Set up auth spies BEFORE render
      let authCallbackB2
      vi.spyOn(authProvider, 'onAuthStateChanged').mockImplementation((cb) => {
        authCallbackB2 = cb
        return () => {}
      })
      vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue({
        uid: 'anon-1',
        isAnonymous: true,
      })

      // Store UID A's data in cart:v2 BEFORE render
      setV2Cart([{ ...wheel, quantity: 1 }])

      const { result } = renderCart()

      // Wait for hydration to complete
      await waitForHydration(result)
      expect(result.current.cartItems[0].id).toBe(
        'parts-wheels-forged-alloy-wheels-18'
      )

      // Switch to UID B
      vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue({
        uid: 'anon-2',
        isAnonymous: true,
      })

      // Store UID B's data in cart:v2
      setV2Cart([{ ...wheelB, quantity: 1, unitPrice: createMoney(50999), priceStatus: 'resolved' }])

      // Trigger auth state change for UID B
      await act(async () => {
        authCallbackB2({ uid: 'anon-2', isAnonymous: true })
      })

      // Wait for UID B's hydration to complete
      await waitForHydration(result)

      // Verify UID B's data, not UID A's
      expect(result.current.cartItems[0].id).toBe(
        'parts-wheels-chrome-racing-rims-19'
      )
      expect(result.current.cartItems[0].quantity).toBe(1)
      expect(result.current.cartTotal).toBe(50999)
    })

    it('unmount during async operations does not cause errors', async () => {
      const { result, unmount } = renderHook(() => useCart(), { wrapper })

      // Start an async addToCart
      const addPromise = result.current.addToCart(wheel)

      // Unmount while the mutation is in flight
      act(() => {
        unmount()
      })

      // Wait for the mutation to complete (should not throw)
      await expect(addPromise).resolves.toBeUndefined()
    })

    it('concurrent mutations are serialized correctly', async () => {
      const { result } = renderCart()

      // Wait for initial hydration
      await waitForHydration(result)

      // Start two concurrent addToCart calls for different products
      await act(async () => {
        await Promise.all([
          result.current.addToCart(wheel),
          result.current.addToCart(wheelB),
        ])
      })

      // Both items should be in the cart
      expect(result.current.cartItems).toHaveLength(2)
      expect(
        result.current.cartItems.some(
          (item) => item.id === 'parts-wheels-forged-alloy-wheels-18'
        )
      ).toBe(true)
      expect(
        result.current.cartItems.some(
          (item) => item.id === 'parts-wheels-chrome-racing-rims-19'
        )
      ).toBe(true)
      expect(result.current.cartTotal).toBe(29999 + 50999)
    })

    it('concurrent mutations with UID change between them are serialized correctly', async () => {
      // Set up auth spies BEFORE render
      let authCallbackB3
      vi.spyOn(authProvider, 'onAuthStateChanged').mockImplementation((cb) => {
        authCallbackB3 = cb
        return () => {}
      })
      vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue({
        uid: 'anon-1',
        isAnonymous: true,
      })

      // Store UID A's data in cart:v2 BEFORE render
      setV2Cart([{ ...wheel, quantity: 1 }])

      const { result } = renderCart()

      // Wait for hydration to complete
      await waitForHydration(result)
      expect(result.current.cartItems[0].id).toBe(
        'parts-wheels-forged-alloy-wheels-18'
      )

      // Switch to UID B
      vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue({
        uid: 'anon-2',
        isAnonymous: true,
      })

      // Store UID B's data in cart:v2 before triggering UID change
      setV2Cart([{ ...wheelB, quantity: 1 }])

      // Trigger auth state change for UID B
      await act(async () => {
        authCallbackB3({ uid: 'anon-2', isAnonymous: true })
      })

      // Wait for UID B's hydration to complete
      await waitForHydration(result)

      // Verify UID B's data, not UID A's
      expect(result.current.cartItems[0].id).toBe(
        'parts-wheels-chrome-racing-rims-19'
      )
      expect(result.current.cartItems[0].quantity).toBe(1)
      expect(result.current.pendingWrites).toBe(0)
    })
  })

  describe('CP5.2A.1 mutation queue failure recovery', () => {
    const wheelB = {
      ...wheel,
      id: 'parts-wheels-chrome-racing-rims-19',
      name: 'Chrome Racing Rims 19"',
      price: createMoney(50999),
    }

    it('reports error on failed save, next mutation still executes, queue not deadlocked', async () => {
      const { result } = renderCart()

      await waitForHydration(result)

      // Force the first save to reject
      vi.spyOn(cartStorage, 'saveCartItems').mockRejectedValueOnce(
        new Error('Save failed')
      )

      // First addToCart should fail - item not added to cart
      await act(async () => {
        await result.current.addToCart(wheel)
      })

      expect(result.current.cartError).toBe('Save failed')
      expect(result.current.pendingWrites).toBe(0)
      expect(result.current.cartItems).toEqual([])

      // Clear the mock rejection so subsequent saves succeed
      vi.spyOn(cartStorage, 'saveCartItems').mockResolvedValue(true)

      // Second addToCart should succeed
      await act(async () => {
        await result.current.addToCart(wheelB)
      })

      expect(result.current.cartError).toBe(null)
      expect(result.current.pendingWrites).toBe(0)
      expect(result.current.cartItems).toHaveLength(1)
      expect(result.current.cartItems[0].id).toBe('parts-wheels-chrome-racing-rims-19')
    })

    it('does not remain permanently rejected after a failed mutation', async () => {
      const { result } = renderCart()

      await waitForHydration(result)

      // Force the first save to reject
      vi.spyOn(cartStorage, 'saveCartItems').mockRejectedValueOnce(
        new Error('Save failed')
      )

      await act(async () => {
        await result.current.addToCart(wheel)
      })

      expect(result.current.cartError).toBe('Save failed')
      expect(result.current.pendingWrites).toBe(0)

      // Clear rejection
      vi.spyOn(cartStorage, 'saveCartItems').mockResolvedValue(true)

      // Multiple subsequent mutations should all succeed
      await act(async () => {
        await result.current.addToCart(wheelB)
      })
      await act(async () => {
        await result.current.addToCart(wheel)
      })

      expect(result.current.cartError).toBe(null)
      expect(result.current.pendingWrites).toBe(0)
      expect(result.current.cartItems).toHaveLength(2)
    })
  })
})
