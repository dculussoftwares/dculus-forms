import { describe, it, expect } from 'vitest';
import { renderEmailLayout } from '../emailLayout.js';
import { buildFromHeader } from '../../services/emailService.js';

describe('branded email layout', () => {
  const base = { title: 'T', bodyHtml: '<p>Body</p>' };

  it('keeps the Dculus header when there is no brand', () => {
    const html = renderEmailLayout(base);
    expect(html).toContain('Dculus&nbsp;Forms');
    expect(html).toContain('This email was sent from');
  });

  it('shows the brand logo and escapes the brand name', () => {
    const html = renderEmailLayout({
      ...base,
      brand: { name: 'Acme "<b>"', logoUrl: 'https://cdn.example/logo.png', primaryColor: '#e11d48' },
    });
    expect(html).toContain('<img src="https://cdn.example/logo.png"');
    expect(html).toContain('alt="Acme &quot;&lt;b&gt;&quot;"');
    expect(html).toContain('4px solid #e11d48');
    expect(html).not.toContain('Dculus&nbsp;Forms</span>');
    expect(html).toContain('using Dculus Forms');
  });

  it('uses the brand colour band without a logo and ignores invalid colours', () => {
    expect(renderEmailLayout({ ...base, brand: { name: 'Acme', primaryColor: '#fde047' } })).toContain(
      'background-color:#fde047'
    );
    expect(renderEmailLayout({ ...base, brand: { name: 'Acme', primaryColor: 'red;x' } })).not.toContain('red;x');
  });
});

describe('buildFromHeader', () => {
  it('keeps the configured sender without a name', () => {
    expect(buildFromHeader('no-reply@dculus.com', null)).toBe('no-reply@dculus.com');
  });

  it('replaces only the display name', () => {
    expect(buildFromHeader('Dculus <no-reply@dculus.com>', 'Acme')).toEqual({
      name: 'Acme via Dculus Forms',
      address: 'no-reply@dculus.com',
    });
  });

  it('strips characters that could inject headers', () => {
    expect(buildFromHeader('no-reply@dculus.com', 'Acme\r\nBcc: x@y.z "<>\\')).toEqual({
      name: 'AcmeBcc: x@y.z  via Dculus Forms'.replace('  ', ' '),
      address: 'no-reply@dculus.com',
    });
  });
});
