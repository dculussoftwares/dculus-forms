import { getRuntimeConfig } from '@dculus/utils';

/**
 * Deployment edition, read from the deploy-time /config.js
 * (`window.__APP_CONFIG__.VITE_DCULUS_EDITION`). Unset means `cloud`, so
 * existing deployments are unchanged. It must match the backend's
 * DCULUS_EDITION; the backend enforces the rules either way, this only decides
 * what the UI shows. For local development, set it in public/config.js.
 *
 * (No `import.meta.env` fallback: this module is imported by components that
 * jest renders, and jest's CommonJS transform cannot parse `import.meta`.)
 */
export function isSelfHostedEdition(): boolean {
  const value = getRuntimeConfig('VITE_DCULUS_EDITION');
  return (value ?? '').trim().toLowerCase() === 'selfhosted';
}

/** Pricing, checkout, plans, add-ons and the Billing settings exist only in the cloud edition. */
export function isBillingUiEnabled(): boolean {
  return !isSelfHostedEdition();
}

/**
 * Optional features an operator may leave unconfigured on a self-hosted instance. The `web`
 * container writes "true"/"false" for each from the instance's .env; a missing value means
 * available, so the cloud (which sets none of them) is unchanged.
 */
const isFeatureAvailable = (key: string): boolean =>
  (getRuntimeConfig(key) ?? '').trim().toLowerCase() !== 'false';

/** AI form generation, the builder's AI chat and AI sample data. */
export const isAiAvailable = (): boolean => isFeatureAvailable('VITE_FEATURE_AI');

export const isGoogleSignInAvailable = (): boolean => isFeatureAvailable('VITE_FEATURE_GOOGLE_SIGN_IN');

/** Cloudflare Turnstile: without both keys the setting would protect nothing. */
export const isBotProtectionAvailable = (): boolean => isFeatureAvailable('VITE_FEATURE_BOT_PROTECTION');

export type ImageSearchProvider = 'pexels' | 'pixabay';

/** Stock photo/video sources the backend has an API key for. */
export function availableImageSearchProviders(): ImageSearchProvider[] {
  const providers: ImageSearchProvider[] = [];
  if (isFeatureAvailable('VITE_FEATURE_PEXELS')) providers.push('pexels');
  if (isFeatureAvailable('VITE_FEATURE_PIXABAY')) providers.push('pixabay');
  return providers;
}

const INTEGRATION_FEATURES: Record<string, string> = {
  'google-sheets': 'VITE_FEATURE_GOOGLE_SHEETS',
  'microsoft-sheets': 'VITE_FEATURE_MICROSOFT',
};

/** Whether an integration can be connected here; types without server-side credentials always can. */
export function isIntegrationAvailable(pluginType: string): boolean {
  const key = INTEGRATION_FEATURES[pluginType];
  return !key || isFeatureAvailable(key);
}

/** Account types an automation can save to on this server. */
export const availableAccountProviders = (): ('google' | 'microsoft')[] => [
  ...(isIntegrationAvailable('google-sheets') ? (['google'] as const) : []),
  ...(isIntegrationAvailable('microsoft-sheets') ? (['microsoft'] as const) : []),
];
