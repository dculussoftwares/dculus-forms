// Leaf module (no imports) so schemas built at module load can use these without an import cycle.
// Holds the URL field's pure rules; the UrlField class itself lives in index.ts.

/** Longest URL a URL field accepts (the common browser/server limit). */
export const URL_FIELD_MAX_LENGTH = 2048;

// Schemes that must never be stored, even if they would parse.
const BLOCKED_SCHEME = /^(javascript|data|file|vbscript|blob|about|mailto|tel|ftp):/i;
const HAS_HTTP_SCHEME = /^https?:\/\//i;
const HAS_ANY_AUTHORITY_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const WHITESPACE = /\s/;

/**
 * Turns what a respondent typed into the value a URL field stores, or null when it
 * can't be a web address. A missing scheme gets "https://"; the text is otherwise kept
 * exactly as typed (no trailing slash added), so the result is stable:
 * normalizeUrlValue(normalizeUrlValue(x)) === normalizeUrlValue(x). '' stays ''.
 */
export const normalizeUrlValue = (input: unknown): string | null => {
  if (typeof input !== 'string') return null;
  const text = input.trim();
  if (text === '') return '';
  if (WHITESPACE.test(text) || BLOCKED_SCHEME.test(text)) return null;
  let candidate = text;
  if (!HAS_HTTP_SCHEME.test(candidate)) {
    // Any other "scheme://" (ftp://, chrome://) is not a web address
    if (HAS_ANY_AUTHORITY_SCHEME.test(candidate)) return null;
    candidate = `https://${candidate}`;
  }
  if (candidate.length > URL_FIELD_MAX_LENGTH) return null;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  const host = parsed.hostname;
  if (!host || parsed.username || parsed.password) return null;
  // The parser only yields a bracketed hostname for a valid IPv6 literal ([::1], [2001:db8::1])
  const isIpv6 = host.startsWith('[') && host.endsWith(']');
  // Otherwise a real host has a dot (example.com, 192.168.0.1) or is localhost
  if (!isIpv6 && host !== 'localhost' && !host.includes('.')) return null;
  if (host.startsWith('.') || host.endsWith('.')) return null;
  return candidate;
};

/** True for a non-empty value that is already exactly what a URL field stores. */
export const isStoredUrlValue = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && normalizeUrlValue(value) === value;
