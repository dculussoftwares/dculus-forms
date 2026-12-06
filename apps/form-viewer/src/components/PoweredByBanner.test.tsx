import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import PoweredByBanner, { POWERED_BY_URL } from './PoweredByBanner';

describe('PoweredByBanner', () => {
  it('links to Dculus in a new tab without nofollow', () => {
    render(<PoweredByBanner />);
    const link = screen.getByRole('link', { name: /powered by dculus forms/i });
    expect(link).toHaveAttribute('href', POWERED_BY_URL);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel')).not.toMatch(/nofollow/);
    expect(POWERED_BY_URL).toContain('utm_source=powered_by');
  });
});
