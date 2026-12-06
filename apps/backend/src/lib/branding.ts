import { isBillingEnabled } from './edition.js';
import { subscriptionRepository } from '../repositories/subscriptionRepository.js';
import { logger } from './logger.js';

/** Plan id of Chargebee's free plan (see docs/pricing-plan-catalog.json). */
const FREE_PLAN_ID = 'free';

/**
 * Whether the public form viewer shows the "Powered by Dculus" banner for an
 * organization. Free-plan organizations show it; every paid plan (including
 * enterprise) removes it. Self-hosted installs never show it. A missing
 * subscription row, or a failed lookup, hides the banner rather than
 * branding a customer's form by mistake.
 *
 * Kept as the single decision point so it can later read a Chargebee
 * entitlement instead of the plan id without touching callers.
 */
export async function shouldShowBranding(organizationId: string): Promise<boolean> {
  if (!isBillingEnabled()) return false;
  try {
    const subscription = await subscriptionRepository.findUnique({
      where: { organizationId },
      select: { planId: true },
    });
    return subscription?.planId === FREE_PLAN_ID;
  } catch (error) {
    logger.error('[Branding] Subscription lookup failed; hiding the banner', error);
    return false;
  }
}
