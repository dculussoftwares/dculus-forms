import { getRuntimeConfig } from '@dculus/utils';

export function getApiBaseUrl(): string {
  return getRuntimeConfig('VITE_API_URL', import.meta.env.VITE_API_URL) || 'http://localhost:4000';
}

export function getGraphQLUrl(): string {
  return getRuntimeConfig('VITE_GRAPHQL_URL', import.meta.env.VITE_GRAPHQL_URL) || `${getApiBaseUrl()}/graphql`;
}

/**
 * GraphQL WebSocket (graphql-ws) endpoint, used only by the public live-results
 * page. Derived from the HTTP GraphQL URL unless VITE_GRAPHQL_WS_URL is set.
 */
export function getGraphQLWsUrl(): string {
  const url = getRuntimeConfig('VITE_GRAPHQL_WS_URL', import.meta.env.VITE_GRAPHQL_WS_URL);
  return url || getGraphQLUrl().replace(/^http/, 'ws');
}

export function getUploadUrl(): string {
  return `${getApiBaseUrl()}/upload`;
}

export function getCdnEndpoint(): string {
  return getRuntimeConfig('VITE_CDN_ENDPOINT', import.meta.env.VITE_CDN_ENDPOINT) || '';
}

/**
 * OpenPanel product analytics client id. Empty (e.g. local dev) disables analytics.
 */
export function getOpenPanelClientId(): string {
  return getRuntimeConfig('VITE_OPENPANEL_CLIENT_ID', import.meta.env.VITE_OPENPANEL_CLIENT_ID) || '';
}

/**
 * First-party OpenPanel path on this site's own domain (forwarded to the OpenPanel API).
 */
export function getOpenPanelApiUrl(): string {
  return getRuntimeConfig('VITE_OPENPANEL_API_URL', import.meta.env.VITE_OPENPANEL_API_URL) || '/_e';
}

/**
 * Cloudflare Turnstile site key (public). Empty disables the widget; the
 * backend then decides whether a protected form can still be submitted.
 */
export function getTurnstileSiteKey(): string {
  return getRuntimeConfig('VITE_TURNSTILE_SITE_KEY', import.meta.env.VITE_TURNSTILE_SITE_KEY) || '';
}

/** False only when a self-hosted instance has no Google credentials (written to /config.js). */
export function isGoogleSignInAvailable(): boolean {
  return getRuntimeConfig('VITE_FEATURE_GOOGLE_SIGN_IN') !== 'false';
}
