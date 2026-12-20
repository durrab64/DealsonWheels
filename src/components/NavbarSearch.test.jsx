import { screen, configure } from '@testing-library/react'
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

describe('navbar search accessibility', () => {
  it('gives every search field an accessible name', async () => {
    renderApp('/')

    await screen.findByRole('heading', { level: 1, name: /deals on\s+wheels/i })

    const searchInputs = document.querySelectorAll('input[placeholder="Search for upgrades..."]')
    expect(searchInputs.length).toBeGreaterThan(0)
    expect(screen.getAllByRole('textbox', { name: 'Search the catalog' })).toHaveLength(
      searchInputs.length
    )
  })
})
