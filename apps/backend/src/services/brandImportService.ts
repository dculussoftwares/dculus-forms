import * as cheerio from 'cheerio';
import sharp from 'sharp';
import { Vibrant } from 'node-vibrant/node';
import type { FormFontId } from '@dculus/types';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { contrastRatio } from '@dculus/utils';
import { createGraphQLError } from '#graphql-errors';
import { safeFetch, UnsafeUrlError, type SafeFetchResponse } from '../lib/safeFetch.js';
import { logger } from '../lib/logger.js';
import { downloadFileBuffer, uploadFile } from './fileUploadService.js';

/**
 * Brand kit import without AI: reads a website's own markup and styles
 * (cheerio) and a logo's pixels (sharp + node-vibrant).
 *
 * Every request goes through `safeFetch` (SSRF guard, pinned address, byte cap,
 * timeout); redirects are followed by hand so each hop is validated again.
 */

/** Font detection reads at most this much CSS. */
const MAX_CSS_SCAN_CHARS = 500_000;
const MAX_REDIRECTS = 4;
const HTML_MAX_BYTES = 1.5 * 1024 * 1024;
const CSS_MAX_BYTES = 400 * 1024;
const MANIFEST_MAX_BYTES = 64 * 1024;
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const MAX_STYLESHEETS = 4;
const MAX_LOGO_CANDIDATES = 8;
const LOGO_MAX_EDGE = 512;
const USER_AGENT = 'Mozilla/5.0 (compatible; DculusBrandImport/1.0; +https://dculus.com)';

export interface ImportedColor {
  hex: string;
  /** Where it came from: theme-color, manifest, css-variable, css, logo. */
  source: string;
}

export interface WebsiteBrandImport {
  sourceUrl: string;
  siteName: string | null;
  colors: ImportedColor[];
  suggestedPrimary: string | null;
  headingFont: FormFontId | null;
  bodyFont: FormFontId | null;
  logoCandidates: string[];
}

export interface ImportedLogo {
  key: string;
  url: string;
  colors: string[];
  suggestedPrimary: string | null;
}

const importError = (message: string) => createGraphQLError(message, GRAPHQL_ERROR_CODES.BAD_USER_INPUT);

/** Accepts "acme.com", "www.acme.com/about" or a full http(s) URL. */
export function normalizeWebsiteUrl(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || trimmed.length > 500) throw importError('Enter a website address');
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw importError('That does not look like a website address');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw importError('Only http and https websites can be imported');
  if (url.username || url.password) throw importError('Website addresses with a login cannot be imported');
  url.hash = '';
  return url.toString();
}

/** GET with manual, re-validated redirects. */
async function fetchFollowing(rawUrl: string, maxBytes: number, accept: string): Promise<{ url: string; res: SafeFetchResponse }> {
  let current = rawUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const res = await safeFetch(current, {
      method: 'GET',
      maxResponseBytes: maxBytes,
      timeoutMs: 10_000,
      headers: { 'User-Agent': USER_AGENT, Accept: accept, 'Accept-Encoding': 'identity' },
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.location;
      if (!location) break;
      current = new URL(location, current).toString();
      continue;
    }
    return { url: current, res };
  }
  throw importError('The website redirected too many times');
}

// ---------------------------------------------------------------------------
// Colours

const HEX_RE = /#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi;
const RGB_RE = /rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:[\s,/]+[\d.]+%?)?\s*\)/gi;
// Custom property declarations, with bounded name/value lengths so a long run of
// hyphens or word characters costs linear time (an unbounded name with a keyword
// in the middle backtracks quadratically). The name is checked separately.
const CSS_VAR_RE = /--([\w-]{1,100})\s*:\s*([^;}{]{1,300})/g;
const BRAND_VAR_NAME_RE = /primary|brand|accent|main|theme/i;

export function toHex6(value: string): string | null {
  const v = value.trim().toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  const rgb = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/.exec(v);
  if (rgb) {
    const channels = rgb.slice(1, 4).map(Number);
    if (channels.some((c) => c > 255)) return null;
    return `#${channels.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
  }
  return null;
}

/** Greys, near-white and near-black say nothing about a brand. */
export function isBrandish(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  const saturation = max === min ? 0 : (max - min) / (1 - Math.abs(2 * lightness - 1));
  return saturation >= 0.25 && lightness >= 0.12 && lightness <= 0.88;
}

/** Ranks brand colours found in CSS: custom properties named like a brand colour count most. */
export function rankCssColors(css: string): ImportedColor[] {
  const scores = new Map<string, { score: number; source: string }>();
  const add = (raw: string, weight: number, source: string) => {
    const hex = toHex6(raw);
    if (!hex || !isBrandish(hex)) return;
    const entry = scores.get(hex) ?? { score: 0, source };
    entry.score += weight;
    if (weight > 1) entry.source = source;
    scores.set(hex, entry);
  };
  css = css.slice(0, MAX_CSS_SCAN_CHARS);
  for (const match of css.matchAll(CSS_VAR_RE)) {
    if (!BRAND_VAR_NAME_RE.test(match[1])) continue;
    const value = match[2];
    for (const hex of value.match(HEX_RE) ?? []) add(hex, 25, 'css-variable');
    for (const rgb of value.match(RGB_RE) ?? []) add(rgb, 25, 'css-variable');
  }
  for (const hex of css.match(HEX_RE) ?? []) add(hex, 1, 'css');
  for (const rgb of css.match(RGB_RE) ?? []) add(rgb, 1, 'css');
  return [...scores.entries()]
    .sort((a, b) => b[1].score - a[1].score)
    .map(([hex, { source }]) => ({ hex, source }));
}

/** First colour that works as a button fill with white text (3:1, large-text AA), else the first. */
export function pickPrimary(colors: string[]): string | null {
  return colors.find((hex) => contrastRatio(hex, '#ffffff') >= 3) ?? colors[0] ?? null;
}

// ---------------------------------------------------------------------------
// Fonts

const FONT_ALIASES: Record<string, FormFontId> = {
  inter: 'inter',
  roboto: 'roboto',
  poppins: 'poppins',
  lora: 'lora',
  playfairdisplay: 'playfair',
  playfair: 'playfair',
  merriweather: 'merriweather',
  spacegrotesk: 'space-grotesk',
  dmsans: 'dm-sans',
  notosanstamil: 'noto-sans-tamil',
  muktamalar: 'mukta-malar',
  // Close stand-ins for popular families outside the catalog
  montserrat: 'poppins',
  raleway: 'poppins',
  worksans: 'dm-sans',
  manrope: 'dm-sans',
  plusjakartasans: 'dm-sans',
  opensans: 'inter',
  lato: 'inter',
  nunito: 'inter',
  nunitosans: 'inter',
  sourcesanspro: 'inter',
  sourcesans3: 'inter',
  helvetica: 'inter',
  helveticaneue: 'inter',
  arial: 'inter',
  ibmplexsans: 'inter',
  ubuntu: 'roboto',
  robotoflex: 'roboto',
  georgia: 'merriweather',
  timesnewroman: 'merriweather',
  sourceserifpro: 'merriweather',
  librebaskerville: 'lora',
  ebgaramond: 'lora',
  cormorantgaramond: 'playfair',
  dmserifdisplay: 'playfair',
};

export function matchFont(family: string): FormFontId | null {
  const key = family.replace(/["']/g, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
  return FONT_ALIASES[key] ?? null;
}

/** Families from Google Fonts URLs and font-family declarations, most used first. */
export function rankFonts(css: string, googleFontHrefs: string[]): { heading: FormFontId | null; body: FormFontId | null } {
  const counts = new Map<FormFontId, number>();
  const bump = (id: FormFontId | null, weight: number) => {
    if (id) counts.set(id, (counts.get(id) ?? 0) + weight);
  };
  let heading: FormFontId | null = null;

  for (const href of googleFontHrefs) {
    try {
      const url = new URL(href);
      for (const family of url.searchParams.getAll('family')) {
        for (const part of family.split('|')) bump(matchFont(part.split(':')[0].replace(/\+/g, ' ')), 5);
      }
    } catch {
      // ignore malformed links
    }
  }
  // Walks the rules with indexOf (linear): a backtracking regex over the whole
  // stylesheet is quadratic on long runs without braces (big comments, minified data)
  let cursor = 0;
  const source = css.slice(0, MAX_CSS_SCAN_CHARS);
  while (cursor < source.length) {
    const open = source.indexOf('{', cursor);
    if (open === -1) break;
    const close = source.indexOf('}', open);
    const end = close === -1 ? source.length : close;
    const selector = source.slice(Math.max(cursor, open - 300), open);
    const family = /font-family\s*:\s*([^;}]+)/i.exec(source.slice(open + 1, end));
    if (family) {
      const id = matchFont(family[1].split(',')[0]);
      bump(id, 1);
      if (!heading && id && /\bh[1-3]\b/i.test(selector)) heading = id;
    }
    cursor = end + 1;
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  const body = ranked[0] ?? null;
  return { heading: heading ?? body, body };
}

// ---------------------------------------------------------------------------
// Website

function siteNameOf($: cheerio.CheerioAPI): string | null {
  const candidates = [
    $('meta[property="og:site_name"]').attr('content'),
    $('meta[name="application-name"]').attr('content'),
    $('title').first().text().split(/\s[|\-–—·:]\s/)[0],
  ];
  const name = candidates.map((c) => c?.trim()).find((c) => !!c);
  return name ? name.slice(0, 60) : null;
}

function logoCandidatesOf($: cheerio.CheerioAPI, base: string, siteName: string | null): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (href: string | undefined) => {
    if (!href || href.startsWith('data:')) return;
    try {
      const url = new URL(href, base);
      // SVG logos are fine here: they are rasterized to PNG before anything is stored
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return;
      // The same icon is often listed in several sizes of one file
      const identity = `${url.host}${url.pathname}`;
      if (seen.has(identity)) return;
      seen.add(identity);
      out.push(url.toString());
    } catch {
      // ignore
    }
  };

  // The site's own logo: in the header, inside a link home, or named after the site.
  // (Pages full of customer logos also say "logo" in their alt text, so that alone is not enough.)
  const origin = new URL(base).origin;
  const siteWord = siteName?.split(/\s+/)[0]?.toLowerCase();
  const isHomeLink = (href: string | undefined) => {
    if (!href) return false;
    try {
      const url = new URL(href, base);
      return url.origin === origin && (url.pathname === '/' || url.pathname === '');
    } catch {
      return false;
    }
  };
  const strong: string[] = [];
  const weak: string[] = [];
  for (const el of $('img').toArray()) {
    const $el = $(el);
    const attrs = `${$el.attr('class') ?? ''} ${$el.attr('id') ?? ''} ${$el.attr('alt') ?? ''}`.toLowerCase();
    const file = ($el.attr('src') ?? '').split(/[?#]/)[0].split('/').pop()?.toLowerCase() ?? '';
    if (!/logo/.test(attrs) && !/logo/.test(file)) continue;
    const src = $el.attr('src');
    if (!src) continue;
    // A sentence of alt text describes a photo ("… imitating the Acme logo"); big images are photos too
    if (($el.attr('alt') ?? '').length > 40 || Number($el.attr('width')) >= 1000) continue;
    if (isHomeLink($el.closest('a').attr('href')) || (!!siteWord && (attrs.includes(siteWord) || file.includes(siteWord)))) {
      strong.push(src);
    } else if ($el.closest('header, nav, [role="banner"]').length > 0) {
      // Menus often list customer logos too, so a header image alone is a weak signal
      weak.push(src);
    }
  }
  strong.slice(0, 3).forEach(push);

  // Largest touch icon / icon: usually the brand mark
  const icons = $('link[rel~="apple-touch-icon"], link[rel~="icon"], link[rel="shortcut icon"]')
    .toArray()
    .map((el) => ({ href: $(el).attr('href'), size: Number(($(el).attr('sizes') ?? '').split('x')[0]) || 0 }))
    .sort((a, b) => b.size - a.size);
  for (const icon of icons) push(icon.href);
  push($('meta[property="og:logo"]').attr('content'));
  push('/apple-touch-icon.png');
  weak.slice(0, 1).forEach(push);
  return out.slice(0, MAX_LOGO_CANDIDATES);
}

export async function importBrandFromWebsite(rawUrl: string): Promise<WebsiteBrandImport> {
  const start = normalizeWebsiteUrl(rawUrl);
  let page: { url: string; res: SafeFetchResponse };
  try {
    page = await fetchFollowing(start, HTML_MAX_BYTES, 'text/html,application/xhtml+xml');
  } catch (error) {
    if (error instanceof UnsafeUrlError) throw importError('That website address is not allowed');
    if ((error as { extensions?: unknown }).extensions) throw error;
    logger.warn(`[BrandImport] Could not load ${start}: ${(error as Error).message}`);
    throw importError('We could not reach that website');
  }
  if (page.res.status >= 400) throw importError(`The website answered with an error (${page.res.status})`);
  const contentType = String(page.res.headers['content-type'] ?? '');
  if (contentType && !/html/i.test(contentType)) throw importError('That address is not a web page');

  const $ = cheerio.load(page.res.body);
  const base = (() => {
    const href = $('base[href]').attr('href');
    try {
      return href ? new URL(href, page.url).toString() : page.url;
    } catch {
      return page.url;
    }
  })();

  const colors: ImportedColor[] = [];
  const addColor = (raw: string | undefined, source: string) => {
    const hex = raw ? toHex6(raw) : null;
    if (hex && isBrandish(hex) && !colors.some((c) => c.hex === hex)) colors.push({ hex, source });
  };
  $('meta[name="theme-color"]').each((_, el) => addColor($(el).attr('content'), 'theme-color'));
  addColor($('meta[name="msapplication-TileColor"]').attr('content'), 'theme-color');

  // Web app manifest
  const manifestHref = $('link[rel="manifest"]').attr('href');
  if (manifestHref) {
    try {
      const { res } = await fetchFollowing(new URL(manifestHref, base).toString(), MANIFEST_MAX_BYTES, 'application/manifest+json,application/json');
      if (res.status < 400) {
        const manifest = JSON.parse(res.body) as { theme_color?: string };
        addColor(manifest.theme_color, 'manifest');
      }
    } catch {
      // optional
    }
  }

  // Inline styles plus the first few same-site stylesheets
  let css = $('style').toArray().map((el) => $(el).text()).join('\n');
  css += '\n' + $('[style]').toArray().map((el) => `x{${$(el).attr('style')}}`).join('\n');
  const pageHost = new URL(page.url).hostname.replace(/^www\./, '');
  const sheetHrefs = $('link[rel~="stylesheet"]')
    .toArray()
    .map((el) => $(el).attr('href'))
    .filter((href): href is string => !!href);
  const googleFontHrefs = sheetHrefs
    .map((href) => {
      try {
        return new URL(href, base).toString();
      } catch {
        return '';
      }
    })
    .filter((href) => /fonts\.googleapis\.com/.test(href));
  // Own-site stylesheets first, then CDN-hosted ones (many sites serve CSS from another domain)
  const sheetUrls = sheetHrefs
    .map((href) => {
      try {
        return new URL(href, base);
      } catch {
        return null;
      }
    })
    .filter((url): url is URL => !!url && !/fonts\.googleapis\.com/.test(url.hostname));
  const isOwn = (url: URL) => url.hostname.replace(/^www\./, '').endsWith(pageHost);
  const ownSheets = [...sheetUrls.filter(isOwn), ...sheetUrls.filter((url) => !isOwn(url))].slice(0, MAX_STYLESHEETS);
  const sheets = await Promise.all(
    ownSheets.map(async (url) => {
      try {
        const { res } = await fetchFollowing(url.toString(), CSS_MAX_BYTES, 'text/css');
        return res.status < 400 ? res.body : '';
      } catch {
        return '';
      }
    })
  );
  css += '\n' + sheets.join('\n');

  for (const color of rankCssColors(css).slice(0, 8)) addColor(color.hex, color.source);
  const fonts = rankFonts(css, googleFontHrefs);

  return {
    sourceUrl: page.url,
    siteName: siteNameOf($),
    colors: colors.slice(0, 8),
    // From the swatches the dialog shows, so the suggestion is always selectable
    suggestedPrimary: pickPrimary(colors.slice(0, 8).map((c) => c.hex)),
    headingFont: fonts.heading,
    bodyFont: fonts.body,
    logoCandidates: logoCandidatesOf($, base, siteNameOf($)),
  };
}

// ---------------------------------------------------------------------------
// Logo

/** Palette of a logo, brand-like swatches first. */
export async function paletteOf(image: Buffer): Promise<string[]> {
  // Flatten transparency onto white so the palette ignores empty pixels' colour
  const png = await sharp(image).flatten({ background: '#ffffff' }).resize(200, 200, { fit: 'inside' }).png().toBuffer();
  const palette = await Vibrant.from(png).getPalette();
  const order = ['Vibrant', 'DarkVibrant', 'Muted', 'DarkMuted', 'LightVibrant', 'LightMuted'] as const;
  const out: string[] = [];
  for (const name of order) {
    const hex = palette[name]?.hex?.toLowerCase();
    if (hex && !out.includes(hex)) out.push(hex);
  }
  // Brand-like first, keep the rest after
  return [...out.filter(isBrandish), ...out.filter((hex) => !isBrandish(hex))];
}

/** Re-encodes any supported image (svg, ico-as-png, webp, gif…) as a bounded PNG. */
async function normalizeLogo(image: Buffer): Promise<Buffer> {
  return sharp(image, { density: 300, animated: false })
    .resize(LOGO_MAX_EDGE, LOGO_MAX_EDGE, { fit: 'inside', withoutEnlargement: false })
    .png()
    .toBuffer();
}

async function storeLogo(organizationId: string, png: Buffer, name: string): Promise<{ key: string; url: string }> {
  const { Readable } = await import('node:stream');
  const result = await uploadFile({
    file: {
      filename: `${name}.png`,
      mimetype: 'image/png',
      encoding: '7bit',
      createReadStream: () => Readable.from([png]),
    },
    type: 'OrganizationLogo',
    ownerId: organizationId,
  });
  return { key: result.key, url: result.url };
}

/** Downloads a logo from a website, stores it as a PNG brand image, and reads its colours. */
export async function importLogoFromUrl(organizationId: string, rawUrl: string): Promise<ImportedLogo> {
  const start = normalizeWebsiteUrl(rawUrl);
  let res: SafeFetchResponse;
  try {
    ({ res } = await fetchFollowing(start, IMAGE_MAX_BYTES + 1, 'image/*'));
  } catch (error) {
    if (error instanceof UnsafeUrlError) throw importError('That image address is not allowed');
    if ((error as { extensions?: unknown }).extensions) throw error;
    throw importError('We could not download that image');
  }
  if (res.status >= 400) throw importError('We could not download that image');
  if (res.truncated) throw importError('That image is larger than 5 MB');
  let png: Buffer;
  try {
    png = await normalizeLogo(res.bodyBuffer);
  } catch {
    throw importError('That file is not an image we can use');
  }
  const stored = await storeLogo(organizationId, png, 'imported-logo');
  const colors = await paletteOf(png).catch(() => []);
  return { ...stored, colors, suggestedPrimary: pickPrimary(colors.filter(isBrandish)) };
}

/** Colours of a logo already uploaded for this organisation. */
export async function paletteFromLogoKey(organizationId: string, key: string): Promise<{ colors: string[]; suggestedPrimary: string | null }> {
  const prefix = `files/organization-logo/${organizationId.replace(/[^a-zA-Z0-9_-]/g, '')}/`;
  if (!key.startsWith(prefix) || key.includes('..')) {
    throw createGraphQLError('Logo not found', GRAPHQL_ERROR_CODES.NOT_FOUND);
  }
  const image = await downloadFileBuffer(key);
  const colors = await paletteOf(image);
  return { colors, suggestedPrimary: pickPrimary(colors.filter(isBrandish)) };
}
