import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../lib/safeFetch.js', async () => {
  const actual = await vi.importActual<typeof import('../../lib/safeFetch.js')>('../../lib/safeFetch.js');
  return { ...actual, safeFetch: vi.fn() };
});
vi.mock('../fileUploadService.js', () => ({ uploadFile: vi.fn(), downloadFileBuffer: vi.fn() }));

import { safeFetch } from '../../lib/safeFetch.js';
import {
  importBrandFromWebsite,
  isBrandish,
  matchFont,
  normalizeWebsiteUrl,
  pickPrimary,
  rankCssColors,
  rankFonts,
  toHex6,
} from '../brandImportService.js';

const fetchMock = vi.mocked(safeFetch);

const response = (body: string, init: { status?: number; headers?: Record<string, string> } = {}) => ({
  status: init.status ?? 200,
  statusText: 'OK',
  headers: init.headers ?? { 'content-type': 'text/html' },
  body,
  bodyBuffer: Buffer.from(body),
  truncated: false,
});

describe('brandImportService helpers', () => {
  it('normalizes bare domains to https', () => {
    expect(normalizeWebsiteUrl('acme.com')).toBe('https://acme.com/');
    expect(normalizeWebsiteUrl('http://acme.com/about#x')).toBe('http://acme.com/about');
  });

  it('rejects non-web schemes and embedded credentials', () => {
    expect(() => normalizeWebsiteUrl('ftp://acme.com')).toThrow();
    expect(() => normalizeWebsiteUrl('https://user:pass@acme.com')).toThrow();
    expect(() => normalizeWebsiteUrl('')).toThrow();
  });

  it('parses hex and rgb colours', () => {
    expect(toHex6('#ABC')).toBe('#aabbcc');
    expect(toHex6('rgb(255, 0, 16)')).toBe('#ff0010');
    expect(toHex6('rgb(300, 0, 0)')).toBeNull();
    expect(toHex6('red')).toBeNull();
  });

  it('ignores greys, white and black', () => {
    expect(isBrandish('#ffffff')).toBe(false);
    expect(isBrandish('#111111')).toBe(false);
    expect(isBrandish('#808080')).toBe(false);
    expect(isBrandish('#1d4ed8')).toBe(true);
  });

  it('ranks colours named like brand variables above frequent ones', () => {
    const css = `:root{--brand-primary:#e11d48} a{color:#2563eb} b{color:#2563eb} c{color:#2563eb} d{color:#fff}`;
    expect(rankCssColors(css).map((c) => c.hex)).toEqual(['#e11d48', '#2563eb']);
  });

  it('picks a primary that carries white text', () => {
    expect(pickPrimary(['#fde047', '#1d4ed8'])).toBe('#1d4ed8');
    expect(pickPrimary(['#fde047'])).toBe('#fde047');
    expect(pickPrimary([])).toBeNull();
  });

  it('maps font families onto the catalog', () => {
    expect(matchFont('"Playfair Display"')).toBe('playfair');
    expect(matchFont('Montserrat')).toBe('poppins');
    expect(matchFont('Comic Sans MS')).toBeNull();
    expect(
      rankFonts('h1{font-family:"Lora",serif} body{font-family:Inter,sans-serif} p{font-family:Inter}', [
        'https://fonts.googleapis.com/css2?family=Inter:wght@400;700&family=Lora',
      ])
    ).toEqual({ heading: 'lora', body: 'inter' });
  });

  it('scans long hyphen runs for colours in linear time', () => {
    const css = `/*${'-'.repeat(64_000)}*/ :root{--brand-primary:#1d4ed8}`;
    const started = Date.now();
    expect(rankCssColors(css)[0]?.hex).toBe('#1d4ed8');
    expect(Date.now() - started).toBeLessThan(200);
  });

  it('scans large brace-free CSS in linear time', () => {
    const css = `/*${'x'.repeat(200_000)}*/ h2{color:red;font-family:Lora} body{font-family:Inter}`;
    const started = Date.now();
    expect(rankFonts(css, [])).toEqual({ heading: 'lora', body: 'lora' });
    expect(Date.now() - started).toBeLessThan(200);
  });
});

describe('importBrandFromWebsite', () => {
  beforeEach(() => fetchMock.mockReset());

  it('reads name, colours, fonts and logo candidates from the page', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === 'https://acme.com/') return response('', { status: 301, headers: { location: 'https://www.acme.com/' } });
      if (url === 'https://www.acme.com/') {
        return response(`<!doctype html><html><head>
          <title>Acme Rockets | Home</title>
          <meta name="theme-color" content="#0F766E">
          <link rel="stylesheet" href="/main.css">
          <link rel="stylesheet" href="https://cdn.other.com/x.css">
          <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Poppins:wght@600">
          <link rel="apple-touch-icon" sizes="180x180" href="/touch.png">
          </head><body><header><img class="site-logo" src="/img/logo.png" alt="Acme"></header><main><img src="/brand/customer-photo.jpg"><img width="2400" alt="A street whose crossings imitate the Acme logo from above" src="/img/acme-logo-street.jpg"></main></body></html>`);
      }
      if (url === 'https://www.acme.com/main.css') {
        return response(':root{--color-accent:#f97316} h2{font-family:Poppins} body{font-family:"DM Sans"}', {
          headers: { 'content-type': 'text/css' },
        });
      }
      return response('', { status: 404 });
    });

    const result = await importBrandFromWebsite('acme.com');

    expect(result.sourceUrl).toBe('https://www.acme.com/');
    expect(result.siteName).toBe('Acme Rockets');
    expect(result.colors.map((c) => c.hex)).toEqual(['#0f766e', '#f97316']);
    expect(result.suggestedPrimary).toBe('#0f766e');
    expect(result.headingFont).toBe('poppins');
    expect(result.logoCandidates[0]).toBe('https://www.acme.com/img/logo.png');
    expect(result.logoCandidates).toContain('https://www.acme.com/touch.png');
    expect(result.logoCandidates).not.toContain('https://www.acme.com/brand/customer-photo.jpg');
    expect(result.logoCandidates).not.toContain('https://www.acme.com/img/acme-logo-street.jpg');
    // Own stylesheets are read before CDN-hosted ones; Google Fonts CSS is never fetched
    const fetched = fetchMock.mock.calls.map((c) => c[0]);
    expect(fetched.indexOf('https://www.acme.com/main.css')).toBeLessThan(fetched.indexOf('https://cdn.other.com/x.css'));
    expect(fetched.some((u) => new URL(String(u)).hostname === 'fonts.googleapis.com')).toBe(false);
  });

  it('reports pages that are not HTML', async () => {
    fetchMock.mockResolvedValue(response('{}', { headers: { 'content-type': 'application/json' } }));
    await expect(importBrandFromWebsite('acme.com')).rejects.toMatchObject({ extensions: { code: 'BAD_USER_INPUT' } });
  });

  it('stops after too many redirects', async () => {
    fetchMock.mockResolvedValue(response('', { status: 302, headers: { location: '/again' } }));
    await expect(importBrandFromWebsite('acme.com')).rejects.toMatchObject({ extensions: { code: 'BAD_USER_INPUT' } });
  });
});
