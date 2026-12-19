import { safeRedirectPath } from '../safeRedirect';

describe('safeRedirectPath', () => {
  it('accepts internal paths with query and hash', () => {
    expect(safeRedirectPath('/dashboard')).toBe('/dashboard');
    expect(safeRedirectPath('/dashboard/form/abc?tab=settings#top')).toBe('/dashboard/form/abc?tab=settings#top');
  });

  it('rejects external, protocol-relative and script URLs', () => {
    for (const bad of [
      'https://example.com',
      'http://example.com/x',
      '//example.com',
      '///example.com',
      '/\\example.com',
      '\\\\example.com',
      'javascript:alert(1)',
      '/javascript:alert(1)\n',
      'data:text/html,x',
      'dashboard',
      '/a\tb',
      '',
    ]) {
      expect(safeRedirectPath(bad)).toBeNull();
    }
    expect(safeRedirectPath(null)).toBeNull();
    expect(safeRedirectPath(undefined)).toBeNull();
  });

  it('does not redirect back to the sign-in pages', () => {
    expect(safeRedirectPath('/signin')).toBeNull();
    expect(safeRedirectPath('/signup?x=1')).toBeNull();
  });
});
