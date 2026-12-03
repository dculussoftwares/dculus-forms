import { isBillingEnabled, SELF_HOSTED_PLAN_ID } from '../lib/edition.js';
import { logger } from '../lib/logger.js';
import { subscriptionRepository } from '../repositories/index.js';

/** Customer id placeholder on self-hosted rows (the column is required; nothing reads it). */
const SELF_HOSTED_CUSTOMER_PREFIX = 'selfhosted_';

/** Self-hosted usage counters never reset, so the period simply spans far into the future. */
const SELF_HOSTED_PERIOD_YEARS = 100;

/**
 * Creates the subscription row a new organization needs.
 *
 * - cloud: a Chargebee customer plus a $0 free-plan subscription (unchanged behaviour).
 * - selfhosted: a local row on the unlimited `selfhosted` plan. No Chargebee call.
 *
 * Callers own idempotency and error handling, as before.
 */
export async function provisionOrganizationSubscription(params: {
  organizationId: string;
  organizationName: string;
  ownerEmail: string;
}): Promise<void> {
  const { organizationId, organizationName, ownerEmail } = params;

  if (isBillingEnabled()) {
    const { createChargebeeCustomer, createFreeSubscription } = await import('./chargebeeService.js');
    const customerId = await createChargebeeCustomer(organizationId, organizationName, ownerEmail);
    await createFreeSubscription(organizationId, customerId);
    return;
  }

  const now = new Date();
  const periodEnd = new Date(now);
  periodEnd.setFullYear(periodEnd.getFullYear() + SELF_HOSTED_PERIOD_YEARS);

  await subscriptionRepository.createSubscription({
    id: `sub_${organizationId}`,
    organizationId,
    chargebeeCustomerId: `${SELF_HOSTED_CUSTOMER_PREFIX}${organizationId}`,
    chargebeeSubscriptionId: null,
    planId: SELF_HOSTED_PLAN_ID,
    status: 'active',
    viewsUsed: 0,
    submissionsUsed: 0,
    emailsUsed: 0,
    viewsLimit: null,
    submissionsLimit: null,
    emailsLimit: null,
    aiCreditsLimit: null,
    currentPeriodStart: now,
    currentPeriodEnd: periodEnd,
  });
  logger.info('[Subscription] Created self-hosted subscription for organization:', organizationId);
}
