import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from './App';

describe('App', () => {
  it('renders the Aivelo studio dashboard shell', () => {
    render(<App />);
    expect(screen.getByText('Aivelo')).toBeDefined();
    expect(screen.getByText('Studio Dashboard')).toBeDefined();
  });
});
