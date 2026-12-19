const BASE = 'http://internal.invalid';

/**
 * Returns `raw` when it is a same-app path (e.g. "/dashboard/form/1?tab=x"), otherwise null.
 * Rejects absolute and protocol-relative URLs, backslash tricks, javascript:/data: URLs and
 * control characters, so a `redirect=` parameter can never send a user to another site.
 */
export const safeRedirectPath = (raw: string | null | undefined): string | null => {
  if (!raw || typeof raw !== 'string') return null;
  if (!raw.startsWith('/') || raw.startsWith('//')) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return null;
  try {
    const url = new URL(raw, BASE);
    if (url.origin !== BASE) return null;
    const path = `${url.pathname}${url.search}${url.hash}`;
    // Signing in again would just loop
    if (/^\/(signin|signup)(\/|\?|#|$)/.test(path)) return null;
    return path;
  } catch {
    return null;
  }
};
