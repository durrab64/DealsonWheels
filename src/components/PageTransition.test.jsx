import React from 'react'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import PageTransition from './PageTransition'

afterEach(cleanup)

const TransitionedSearch = () => {
  const [searchParams] = useSearchParams()

  return <p data-testid="transitioned-search">{searchParams.get('q') || 'none'}</p>
}

const Harness = () => {
  const location = useLocation()
  const navigate = useNavigate()
  const currentSearch = new URLSearchParams(location.search).get('q') || 'none'

  return (
    <div>
      <button type="button" onClick={() => navigate('/category/exterior?q=updated')}>
        Change query
      </button>
      <button type="button" onClick={() => navigate('/category/exterior')}>
        Clear query
      </button>
      <button type="button" onClick={() => navigate(-1)}>
        Go back
      </button>
      <p data-testid="current-search">{currentSearch}</p>
      <PageTransition>
        <Routes location={location} key={location.pathname}>
          <Route path="/category/exterior" element={<TransitionedSearch />} />
        </Routes>
      </PageTransition>
    </div>
  )
}

const renderHarness = (entry) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Harness />
    </MemoryRouter>
  )

describe('PageTransition query-string navigation', () => {
  it('refreshes the transitioned page when only the query changes', async () => {
    const user = userEvent.setup()
    renderHarness('/category/exterior?q=initial')

    expect(screen.getByTestId('current-search').textContent).toBe('initial')
    expect(screen.getByTestId('transitioned-search').textContent).toBe('initial')

    await user.click(screen.getByRole('button', { name: 'Change query' }))

    await waitFor(() =>
      expect(screen.getByTestId('current-search').textContent).toBe('updated')
    )
    await waitFor(() =>
      expect(screen.getByTestId('transitioned-search').textContent).toBe('updated')
    )
  })

  it('refreshes on an empty query and restores the previous query on back', async () => {
    const user = userEvent.setup()
    renderHarness('/category/exterior?q=initial')

    await user.click(screen.getByRole('button', { name: 'Clear query' }))

    await waitFor(() =>
      expect(screen.getByTestId('transitioned-search').textContent).toBe('none')
    )

    await user.click(screen.getByRole('button', { name: 'Go back' }))

    await waitFor(() =>
      expect(screen.getByTestId('transitioned-search').textContent).toBe('initial')
    )
  })
})
