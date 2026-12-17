import { screen, configure } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderApp } from './test/renderApp'

// Routes are code-split, so the first render of a route waits for its lazy
// chunk. The default 1 s async timeout is too tight when the whole suite runs
// in parallel; 5 s keeps every assertion unchanged.
configure({ asyncUtilTimeout: 5000 })

// These are full-application integration renders (all providers, router and
// route tree). Evidence: each test takes ~1 s idle but 9+ s when the whole
// suite runs in parallel, which exceeded the 5 s default and produced
// unrelated timeouts. A targeted 15 s budget keeps the assertions unchanged;
// it does not apply to other test files.
vi.setConfig({ testTimeout: 15000 })

// Mock IntersectionObserver for framer-motion animations
globalThis.IntersectionObserver = class IntersectionObserver {
  constructor() {}
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('representative routes', () => {
  it('renders the home page', async () => {
    renderApp('/')

    await screen.findByRole('heading', {
      level: 1,
      name: /DEALS ON\s+WHEELS/i,
    })
    screen.getByRole('link', { name: /explore upgrades/i })
  })

  it('renders a category page from real category data', async () => {
    renderApp('/category/exterior')

    await screen.findByRole('heading', { level: 1, name: 'Exterior' })
    // "Wheels & Rims" appears as both a category card title and product card title;
    // verify at least one instance exists.
    expect(screen.getAllByText('Wheels & Rims').length).toBeGreaterThan(0)
  })

  it('renders a child category page from real category data', async () => {
    renderApp('/category/exterior/wheels')

    await screen.findByRole('heading', { level: 1, name: 'Wheels & Rims' })
    // The grid is populated by generated placeholder products. This assertion
    // only verifies the route wires the existing grid and add-to-cart action.
    expect(screen.getAllByRole('button', { name: /add to cart/i }).length).toBeGreaterThan(
      0
    )
  })

  it('renders the car marketplace from tradeInventory', async () => {
    renderApp('/buy-sell')

    await screen.findByRole('heading', { level: 1, name: 'Buy & Sell' })
    screen.getByText('SUZUKI ALTO VXR')
    screen.getByText('Rs 32,20,000')
  })

  it('renders a valid car detail page', async () => {
    renderApp('/category/cars/used/1')

    await screen.findByRole('heading', { level: 1, name: 'SUZUKI ALTO VXR' })
    const tradeLink = screen.getByRole('link', { name: /trade/i })
    expect(tradeLink.getAttribute('href')).toBe('/trade/1')
  })

  it('renders the cart page with its empty state', async () => {
    renderApp('/cart')

    await screen.findByRole('heading', { level: 1, name: 'Shopping Cart' })
    screen.getByText('Your cart is empty')
  })

  it('renders the global 404 for an unknown URL', async () => {
    renderApp('/this/route/does/not/exist')

    await screen.findByRole('heading', { level: 1, name: 'Page not found' })
    screen.getByText('Error 404')
  })
})

describe('not-found behavior', () => {
  it('shows the category not-found state for an unknown category', async () => {
    renderApp('/category/not-a-real-category')

    await screen.findByText('Category not found')
  })

  it('shows the car not-found state for an unknown car id', async () => {
    renderApp('/category/cars/used/999')

    await screen.findByRole('heading', { level: 1, name: 'Car not found' })
  })

  it('shows the product not-found state for an unknown child category', async () => {
    renderApp('/category/exterior/not-a-child/not-a-product')

    await screen.findByText('Product not found')
  })

  it('shows the product not-found state for an unknown product id', async () => {
    // Unknown product ids resolve to a safe not-found state instead of a
    // placeholder. This replaces the previous "any id is accepted" behavior.
    renderApp('/category/exterior/wheels/this-product-does-not-exist')

    expect(screen.getAllByText('Product not found').length).toBeGreaterThan(0)
    expect(screen.queryByText('$399.00')).toBeNull()
  })

  it('resolves a legacy alias to the same product as its canonical id', async () => {
    renderApp('/category/exterior/wheels/wheels-product-0')

    await screen.findByRole('heading', { level: 1, name: 'Forged Alloy Wheels 18"' })
    expect(screen.getAllByText('Rs 299.99').length).toBeGreaterThan(0)
  })
})

describe('CP5.1.2 compliance — no invented shipping or tax', () => {
  it('product page does not advertise free shipping', async () => {
    renderApp('/category/exterior/wheels/parts-wheels-forged-alloy-wheels-18')

    const headings = await screen.findAllByText('Forged Alloy Wheels 18"')
    expect(headings.length).toBeGreaterThan(0)
    // All shipping-related text should be absent from the product page.
    const shippingTexts = screen.queryAllByText(/free shipping|free standard shipping/i)
    expect(shippingTexts.length).toBe(0)
  })

  it('cart page shows subtotal only, no shipping or tax rows', async () => {
    renderApp('/cart')

    const headings = await screen.findAllByText('Shopping Cart')
    expect(headings.length).toBeGreaterThan(0)
    // No "Free shipping" promise should exist
    const freeShippingTexts = screen.queryAllByText(/free shipping/i)
    expect(freeShippingTexts.length).toBe(0)
    // No tax rows
    const taxLabels = screen.queryAllByText(/^tax$/i)
    expect(taxLabels.length).toBe(0)
    // Subtotal and Total should both be present
    const subtotalTexts = screen.queryAllByText(/subtotal/i)
    expect(subtotalTexts.length).toBeGreaterThan(0)
    const totalTexts = screen.queryAllByText(/total/i)
    expect(totalTexts.length).toBeGreaterThan(0)
  })

  it('buy sell page uses canonical PKR formatting', async () => {
    renderApp('/buy-sell')

    const headings = await screen.findAllByText('Buy & Sell')
    expect(headings.length).toBeGreaterThan(0)
    expect(screen.getAllByText('Rs 32,20,000').length).toBeGreaterThan(0)
    expect(screen.queryByText(/\$32,20,000/)).toBeNull()
  })

  it('trade page uses canonical PKR formatting', async () => {
    renderApp('/trade/2')

    const headings = await screen.findAllByText('Toyota Raize 2020')
    expect(headings.length).toBeGreaterThan(0)
    expect(screen.getAllByText('Rs 63,84,000').length).toBeGreaterThan(0)
  })
})
