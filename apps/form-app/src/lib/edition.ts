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
