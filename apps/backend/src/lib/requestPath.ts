/** What logs may show of a request: query strings can carry OAuth codes, tickets and tokens. */
export const requestPath = (req: { originalUrl?: string; url?: string }): string =>
  (req.originalUrl || req.url || '').split('?')[0];
