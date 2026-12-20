import { screen, fireEvent, within, configure, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderApp } from '../test/renderApp'

configure({ asyncUtilTimeout: 10000 })

// Mock IntersectionObserver for framer-motion animations (same as App.test)
globalThis.IntersectionObserver = class IntersectionObserver {
  constructor() {}
  observe() {}
  unobserve() {}
  disconnect() {}
}

const countListings = () => document.querySelectorAll('a[href^="/category/cars/used/"]').length

describe('Buy & Sell price filter', () => {
  it('shows an accessible no-results state and clears the filter', async () => {
    renderApp('/buy-sell')

    expect(await screen.findByRole('heading', { level: 1, name: 'Buy & Sell' })).toBeTruthy()
    expect(countListings()).toBeGreaterThan(0)

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Minimum price' }), {
      target: { value: '999999999' }
    })

    const message = await screen.findByText('No vehicles match')
    expect(countListings()).toBe(0)
    const panel = message.closest('[role="status"]')
    expect(panel).not.toBeNull()

    fireEvent.click(within(panel).getByRole('button', { name: 'Clear price filter' }))

    await waitFor(() => expect(screen.queryByText('No vehicles match')).toBeNull())
    expect(countListings()).toBeGreaterThan(0)
  })
})
