import { describe, it, expect, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { usePageMeta } from './usePageMeta';
import { MAX_TITLE_LENGTH, truncateTitle } from '../locales/viewerShell';

afterEach(() => {
  document.title = 'Dculus Forms';
  document.head.querySelectorAll('meta[name="robots"], meta[property="og:title"], meta[name="twitter:title"]').forEach((el) => el.remove());
});

describe('usePageMeta', () => {
  it('sets the title and noindex, and restores both on unmount', () => {
    document.title = 'Dculus Forms';
    const { unmount } = renderHook(() => usePageMeta({ title: 'Form not found', noindex: true }));
    expect(document.title).toBe('Form not found');
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toContain('noindex');
    unmount();
    expect(document.title).toBe('Dculus Forms');
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
  });

  it('sets share tags only when asked', () => {
    const { unmount } = renderHook(() => usePageMeta({ title: 'Survey', share: true }));
    expect(document.head.querySelector('meta[property="og:title"]')?.getAttribute('content')).toBe('Survey');
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
    unmount();
    expect(document.head.querySelector('meta[property="og:title"]')).toBeNull();
  });
});

describe('truncateTitle', () => {
  it('keeps short titles and caps long ones with an ellipsis', () => {
    expect(truncateTitle('  Survey ')).toBe('Survey');
    const cut = truncateTitle('x'.repeat(400));
    expect(cut.length).toBe(MAX_TITLE_LENGTH);
    expect(cut.endsWith('…')).toBe(true);
  });
});
