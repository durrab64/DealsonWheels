import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

const catalog = vi.hoisted(() => ({ getCategory: vi.fn() }));

vi.mock('../data/catalogRepository', () => ({
  getCategory: (...args) => catalog.getCategory(...args),
  // No spotlight product in these tests.
  getGeneratedProducts: () => [],
}));
vi.mock('../components/Hero', () => ({ default: () => <div>Hero section</div> }));
vi.mock('../components/CategorySection', () => ({
  default: ({ title }) => <div>Category section {title}</div>,
}));
vi.mock('../components/BuySell', () => ({ default: () => <div>Buy sell section</div> }));

import HomePage from './HomePage';

const category = (title) => ({ title, items: [{ id: 'x', name: 'X' }] });

describe('HomePage category resilience', () => {
  beforeEach(() => {
    catalog.getCategory.mockReset();
  });

  afterEach(() => cleanup());

  it('renders without crashing when categories are undefined', () => {
    catalog.getCategory.mockReturnValue(undefined);
    render(<HomePage />);
    expect(screen.getByText('Hero section')).toBeTruthy();
    expect(screen.getByText('Buy sell section')).toBeTruthy();
    expect(screen.queryByText(/Category section/)).toBeNull();
  });

  it('omits categories with an empty product array', () => {
    catalog.getCategory.mockReturnValue({ title: 'Exterior', items: [] });
    render(<HomePage />);
    expect(screen.queryByText(/Category section/)).toBeNull();
    expect(screen.getByText('Buy sell section')).toBeTruthy();
  });

  it('omits malformed category data and provider errors', () => {
    catalog.getCategory
      .mockReturnValueOnce({ title: 'Broken', items: 'not-an-array' })
      .mockImplementationOnce(() => { throw new Error('provider down'); })
      .mockReturnValueOnce(category('Tech'));
    render(<HomePage />);
    expect(screen.getByText('Category section Tech')).toBeTruthy();
    expect(screen.queryByText('Category section Broken')).toBeNull();
    expect(screen.queryByText('Category section exterior')).toBeNull();
  });

  it('renders every valid category normally', () => {
    catalog.getCategory
      .mockReturnValueOnce(category('Exterior'))
      .mockReturnValueOnce(category('Interior'))
      .mockReturnValueOnce(category('Tech'));
    render(<HomePage />);
    expect(screen.getByText('Category section Exterior')).toBeTruthy();
    expect(screen.getByText('Category section Interior')).toBeTruthy();
    expect(screen.getByText('Category section Tech')).toBeTruthy();
  });

  it('keeps the rest of the homepage when no category is available', () => {
    catalog.getCategory.mockReturnValue(null);
    render(<HomePage />);
    expect(screen.getByText('Hero section')).toBeTruthy();
    expect(screen.getByText('Buy sell section')).toBeTruthy();
  });
});
