/**
 * Deployment edition.
 *
 * - `cloud` (default): the hosted SaaS at dculus.com. Chargebee billing, plan
 *   limits from Chargebee entitlements, one organization per user.
 * - `selfhosted`: one instance run by one organization. No Chargebee, no plan
 *   limits, every org gets an unlimited local subscription row.
 *
 * Set with DCULUS_EDITION. Unset means `cloud`, so existing deployments keep
 * their current behaviour without any configuration change. Read on each call
 * (not cached at import) so tests can switch editions per case.
 */
export type Edition = 'cloud' | 'selfhosted';

const EDITIONS: readonly Edition[] = ['cloud', 'selfhosted'];

/** Plan id stored on the local subscription row of a self-hosted organization. */
export const SELF_HOSTED_PLAN_ID = 'selfhosted';

export function parseEdition(raw: string | undefined): Edition {
  const value = (raw ?? '').trim().toLowerCase();
  if (value === '') return 'cloud';
  if ((EDITIONS as readonly string[]).includes(value)) return value as Edition;
  throw new Error(
    `Invalid DCULUS_EDITION "${raw}": expected one of ${EDITIONS.join(', ')}`
  );
}

export function getEdition(): Edition {
  return parseEdition(process.env.DCULUS_EDITION);
}

export function isSelfHosted(): boolean {
  return getEdition() === 'selfhosted';
}

/** Chargebee billing, checkout, plans and add-ons exist only in the cloud edition. */
export function isBillingEnabled(): boolean {
  return getEdition() === 'cloud';
}
