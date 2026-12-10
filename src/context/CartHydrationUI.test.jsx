import React from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { CartProvider, useCart } from '../context/CartContext'
import { authProvider } from '../data/compose.js'
import { V2_CART_STORAGE_KEY } from '../data/providers/cart/mockAsyncProvider'
import { setSimulatedLatency } from '../data/providers/cart/mockAsyncProvider'
import CartPage from '../pages/CartPage'
import CartDrawer from '../components/CartDrawer'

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

const wheel = {
  id: 'parts-wheels-forged-alloy-wheels-18',
  name: 'Forged Alloy Wheels 18"',
  price: 'Rs299.99',
  image: '/wheel.png',
  description: 'Forged alloy wheels',
}

const anonUser = { uid: 'anon-1', isAnonymous: true }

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

const renderCartPage = (initialAuth = anonUser) => {
  vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue(initialAuth)
  return render(
    <MemoryRouter>
      <CartProvider>
        <CartPage />
      </CartProvider>
    </MemoryRouter>
  )
}

const renderCartDrawerOpen = (initialAuth = anonUser) => {
  vi.spyOn(authProvider, 'getCurrentUser').mockReturnValue(initialAuth)
  const Harness = () => {
    const { setIsCartOpen } = useCart()
    React.useEffect(() => {
      setIsCartOpen(true)
    }, [setIsCartOpen])
    return <CartDrawer />
  }
  return render(
    <MemoryRouter>
      <CartProvider>
        <Harness />
      </CartProvider>
    </MemoryRouter>
  )
}

beforeEach(() => {
  setSimulatedLatency(50)
})

afterEach(() => {
  cleanup()
  setSimulatedLatency(0)
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('CP5.2A.1 hydration-aware UI - CartPage', () => {
  it('shows loading state, not empty cart, before hydration completes', async () => {
    setV2Cart([{ ...wheel, quantity: 2 }])
    renderCartPage()

    // Immediately after mount, while hydrating, should show loading state
    expect(screen.getAllByText(/Loading your cart/i).length).toBeGreaterThan(0)
    expect(screen.queryByText(/Your cart is empty/i)).toBeNull()

    // After hydration, should show cart items
    await waitFor(() => {
      expect(screen.getByText(wheel.name)).toBeTruthy()
    })

    expect(screen.queryByText(/Loading your cart/i)).toBeNull()
    expect(screen.getByText(wheel.name)).toBeTruthy()
  })

  it('shows cart items after hydration completes', async () => {
    setV2Cart([
      {
        ...wheel,
        quantity: 2,
        priceStatus: 'resolved',
        unitPrice: { currency: 'PKR', amountMinor: 29999 },
      },
    ])
    renderCartPage()

    await waitFor(() => {
      expect(screen.getByText(wheel.name)).toBeTruthy()
    })

    expect(screen.getByText(wheel.name)).toBeTruthy()
    expect(screen.getByText('Rs 299.99')).toBeTruthy()
  })

  it('shows empty cart state after hydration when cart is empty', async () => {
    setV2Cart([])
    renderCartPage()

    await waitFor(() => {
      expect(screen.getByText(/Your cart is empty/i)).toBeTruthy()
    })

    expect(screen.queryByText(/Loading your cart/i)).toBeNull()
  })

  it('does not show empty cart state during hydration when items exist', async () => {
    setV2Cart([{ ...wheel, quantity: 2 }])
    renderCartPage()

    // During hydration (before waitFor resolves), should NOT show empty cart
    expect(screen.getAllByText(/Loading your cart/i).length).toBeGreaterThan(0)
    expect(screen.queryByText(/Your cart is empty/i)).toBeNull()

    await waitFor(() => {
      expect(screen.getByText(wheel.name)).toBeTruthy()
    })
  })
})

describe('CP5.2A.1 hydration-aware UI - CartDrawer', () => {
  it('shows loading state when opened before hydration completes', async () => {
    setV2Cart([{ ...wheel, quantity: 2 }])
    renderCartDrawerOpen()

    // CartDrawer is open; while hydrating should show loading
    const loadingTexts = screen.getAllByText(/Loading your cart/i)
    expect(loadingTexts.length).toBeGreaterThan(0)
    expect(screen.queryByText(/Your cart is empty/i)).toBeNull()

    await waitFor(() => {
      expect(screen.getByText(wheel.name)).toBeTruthy()
    })

    expect(screen.getByText(wheel.name)).toBeTruthy()
  })

  it('shows cart items after hydration completes', async () => {
    setV2Cart([
      {
        ...wheel,
        quantity: 2,
        priceStatus: 'resolved',
        unitPrice: { currency: 'PKR', amountMinor: 29999 },
      },
    ])
    renderCartDrawerOpen()

    await waitFor(() => {
      expect(screen.getByText(wheel.name)).toBeTruthy()
    })

    expect(screen.getByText(wheel.name)).toBeTruthy()
    expect(screen.getByText('Rs 299.99')).toBeTruthy()
  })

  it('shows empty cart state after hydration when cart is empty', async () => {
    setV2Cart([])
    renderCartDrawerOpen()

    await waitFor(() => {
      expect(screen.getByText(/Your cart is empty/i)).toBeTruthy()
    })

    expect(screen.queryByText(/Loading your cart/i)).toBeNull()
  })
})
