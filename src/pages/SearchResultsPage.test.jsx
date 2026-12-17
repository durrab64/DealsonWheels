import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

const managed = vi.hoisted(() => ({
  value: { managedProducts: [], managedLoading: false },
}));

vi.mock('../hooks/useManagedProducts', () => ({
  useManagedProducts: () => managed.value,
}));

import SearchResultsPage from './SearchResultsPage';
import { searchProducts } from '../data/productSearch';

const PAGE_SIZE = 24;

const renderAt = (url = '/search?q=a') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/search" element={<SearchResultsPage />} />
      </Routes>
    </MemoryRouter>
  );

const cardLinks = () =>
  Array.from(document.querySelectorAll('.search-page-card')).map((a) =>
    a.getAttribute('href')
  );

describe('SearchResultsPage', () => {
  beforeEach(() => {
    managed.value = { managedProducts: [], managedLoading: false };
  });

  afterEach(() => cleanup());

  it('shows every matching product through Load more (no 20 cap)', () => {
    const total = searchProducts('a').length;
    expect(total).toBeGreaterThan(PAGE_SIZE);

    renderAt();
    expect(screen.getByText(`${total} products found for "a"`)).toBeTruthy();
    expect(cardLinks()).toHaveLength(PAGE_SIZE);

    while (screen.queryByRole('button', { name: 'Load more' })) {
      fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    }

    expect(cardLinks()).toHaveLength(total);
    expect(screen.getByText(`All ${total} results shown.`)).toBeTruthy();
  });

  it('never shows duplicates after loading everything', () => {
    renderAt();
    while (screen.queryByRole('button', { name: 'Load more' })) {
      fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    }
    const links = cardLinks();
    expect(new Set(links).size).toBe(links.length);
  });

  it('resets pagination when the query changes', () => {
    renderAt();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(cardLinks().length).toBeGreaterThan(PAGE_SIZE);

    const input = screen.getByRole('searchbox', { name: /search products/i });
    fireEvent.change(input, { target: { value: 'wheel' } });
    fireEvent.submit(input.closest('form'));

    const wheelTotal = searchProducts('wheel').length;
    expect(screen.getByText(`${wheelTotal} products found for "wheel"`)).toBeTruthy();
    expect(cardLinks()).toHaveLength(wheelTotal);
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('combines search with a category filter and resets pagination', () => {
    renderAt();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    const category = searchProducts('a')[0].categoryType;
    const expected = searchProducts('a').filter((r) => r.categoryType === category).length;
    fireEvent.change(screen.getByLabelText(/^Category$/i), { target: { value: category } });

    expect(screen.getByText(`${expected} products found for "a"`)).toBeTruthy();
    expect(cardLinks()).toHaveLength(Math.min(expected, 24));
  });

  it('sorts by price ascending', () => {
    const cheapest = [...searchProducts('a')].sort((x, y) => x.price - y.price)[0];
    renderAt();
    fireEvent.change(screen.getByLabelText(/Sort by/i), { target: { value: 'price-asc' } });
    expect(cardLinks()[0]).toContain(cheapest.id);
  });

  it('shows an empty state for no matches', () => {
    renderAt('/search?q=zzzz-nothing-matches');
    expect(screen.getByText(/No products match/i)).toBeTruthy();
  });

  it('prompts for a search term when the query is empty', () => {
    renderAt('/search');
    expect(screen.getByText(/Enter a search term/i)).toBeTruthy();
  });

  it('shows a loading note while the managed catalog loads', () => {
    managed.value = { managedProducts: [], managedLoading: true };
    renderAt();
    expect(screen.getByText(/Searching the catalog/i)).toBeTruthy();
  });
});
