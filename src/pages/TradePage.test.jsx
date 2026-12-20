import React from 'react'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import TradePage from './TradePage'
import { tradeInventory } from '../data/cars.jsx'

const renderTrade = (id) =>
  render(
    <MemoryRouter initialEntries={[`/trade/${id}`]}>
      <Routes>
        <Route path="/trade/:id" element={<TradePage />} />
        <Route path="/buy-sell" element={<div>Buy and sell page</div>} />
      </Routes>
    </MemoryRouter>
  )

afterEach(cleanup)

describe('TradePage', () => {
  it('shows the listing selected by the route id', () => {
    renderTrade('1')
    const car = tradeInventory.find((item) => item.id === 1)

    expect(screen.getByRole('heading', { name: car.name })).toBeTruthy()
    expect(screen.getByText(car.location)).toBeTruthy()
  })

  it('renders a not-found state for an unknown listing id', () => {
    renderTrade('999')

    expect(screen.getByRole('heading', { name: 'Listing not found' })).toBeTruthy()
    expect(screen.getByRole('link', { name: /back to buy/i }).getAttribute('href')).toBe('/buy-sell')
  })

  it('shows inline demo feedback instead of an alert on submit', () => {
    renderTrade('1')

    fireEvent.click(screen.getByRole('button', { name: /submit trade-in request/i }))

    expect(screen.getByText(/demo only - your trade-in request was not sent/i)).toBeTruthy()
  })
})
