import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import SafeImage from './SafeImage';

afterEach(() => cleanup());

describe('SafeImage', () => {
  it('renders the image when a source is provided', () => {
    render(<SafeImage src="/images/x.png" alt="Wheel" />);
    const img = screen.getByAltText('Wheel');
    expect(img.tagName).toBe('IMG');
    expect(img.getAttribute('src')).toBe('/images/x.png');
  });

  it('renders the fallback when the source is missing', () => {
    render(<SafeImage src="" alt="Wheel" />);
    expect(screen.queryByAltText('Wheel')).toBeNull();
    expect(screen.getByRole('img', { name: 'Wheel' })).toBeTruthy();
  });

  it('renders the fallback when the image fails to load', () => {
    render(<SafeImage src="/broken.png" alt="Broken" />);
    const img = screen.getByAltText('Broken');
    fireEvent.error(img);
    expect(screen.queryByAltText('Broken')).toBeNull();
    expect(screen.getByRole('img', { name: 'Broken' })).toBeTruthy();
  });

  it('recovers when a new valid source is provided', () => {
    const { rerender } = render(<SafeImage src="" alt="Wheel" />);
    rerender(<SafeImage src="/images/x.png" alt="Wheel" />);
    expect(screen.getByAltText('Wheel').tagName).toBe('IMG');
  });
});
