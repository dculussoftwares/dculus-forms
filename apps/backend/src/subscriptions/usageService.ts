import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '#prisma-client';
import {
  emitUsageLimitReached,
  emitUsageLimitExceeded,
  getSubscriptionEventEmitter,
} from './events.js';
import { SubscriptionEventType } from './types.js';
import type { FormViewedEvent, FormSubmittedEvent, EmailSentEvent } from './types.js';
import { logger } from '../lib/logger.js';
import { trackOrgEvent } from '../lib/productAnalyticsContext.js';
import { usageThresholdCrossed } from '../lib/productAnalyticsEvents.js';
import { isLocalDatabase } from '../lib/prisma.js';
import { UNLIMITED_PLAN_LIMITS, type PlanLimits } from '../lib/planLimits.js';
import { isBillingEnabled } from '../lib/edition.js';
import { subscriptionRepository } from '../repositories/subscriptionRepository.js';
import { createGraphQLError } from '../lib/graphqlErrors.js';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';

// Keep the app-side pool small in production (max: 2) — PgBouncer handles
// real server-side pooling. Mirrors the cap used by the main Prisma singleton
// in lib/prisma.ts so this standalone client doesn't silently open up to
// pg's default max of 10 connections.
const connectionString = process.env.DATABASE_URL ?? '';
const max = isLocalDatabase(connectionString) ? undefined : 2;
const adapter = new PrismaPg({ connectionString, max });
const prisma = new PrismaClient({ adapter });

/**
 * Subscription Usage Service
 * Handles tracking and enforcing subscription usage limits
 */

/**
 * Limits applied to a cancelled/expired subscription: the Chargebee `free` plan's
 * entitlements (the org is back on the free tier). There is no hardcoded copy —
 * if Chargebee can't supply them this returns null and callers FAIL CLOSED.
 * Imported lazily because chargebeeService itself imports this module.
 */
const getFloorLimits = async (): Promise<PlanLimits | null> => {
  // Self-hosted instances have no Chargebee and no plan caps.
  if (!isBillingEnabled()) return UNLIMITED_PLAN_LIMITS;
  try {
    const { getPlanLimits } = await import('../services/chargebeeService.js');
    return await getPlanLimits('free');
  } catch (error) {
    logger.error('[Usage Service] Free-plan limits unavailable from Chargebee; failing closed', error);
    return null;
  }
};

// Warning threshold percentage (emit warning at 80% usage)
const WARNING_THRESHOLD = 80;

/**
 * Initialize the usage service
 * Sets up event listeners for usage tracking
 */
export const initializeUsageService = (): void => {
  logger.info('[Usage Service] Initializing subscription usage service...');

  const eventEmitter = getSubscriptionEventEmitter();

  // Track form views
  eventEmitter.on(SubscriptionEventType.FORM_VIEWED, async (event: FormViewedEvent) => {
    try {
      await trackFormView(event.organizationId, event.formId);
    } catch (error: any) {
      logger.error('[Usage Service] Error tracking form view:', error);
    }
  });

  // Usage warnings after a submission (the counter itself is reserved atomically at submit time)
  eventEmitter.on(
    SubscriptionEventType.FORM_SUBMITTED,
    async (event: FormSubmittedEvent) => {
      try {
        await trackFormSubmission(event.organizationId, event.formId);
      } catch (error: any) {
        logger.error('[Usage Service] Error tracking form submission:', error);
      }
    }
  );

  // Track emails sent
  eventEmitter.on(SubscriptionEventType.EMAIL_SENT, async (event: EmailSentEvent) => {
    try {
      await trackEmailSent(event.organizationId, event.formId);
    } catch (error: any) {
      logger.error('[Usage Service] Error tracking email sent:', error);
    }
  });

  logger.info('[Usage Service] Subscription usage service initialized successfully');
};

/**
 * Track a form view
 * Increments the viewsUsed counter and checks limits
 *
 * @param organizationId - ID of the organization
 * @param formId - ID of the form
 */
export const trackFormView = async (
  organizationId: string,
  formId: string
): Promise<void> => {
  // Get current subscription
  const subscription = await prisma.subscription.findUnique({
    where: { organizationId },
  });

  if (!subscription) {
    logger.warn('[Usage Service] No subscription found for organization:', organizationId);
    return;
  }

  // Increment views counter
  const updatedSubscription = await prisma.subscription.update({
    where: { organizationId },
    data: {
      viewsUsed: {
        increment: 1,
      },
    },
  });

  // Check if we need to emit warning or exceeded events
  checkUsageLimits(
    organizationId,
    formId,
    'views',
    updatedSubscription.viewsUsed,
    updatedSubscription.viewsLimit
  );
};

/**
 * Reserve one submission against the organization's plan before the response is stored.
 *
 * The increment is a single conditional UPDATE, so a burst of concurrent submissions cannot pass
 * the limit together (the old read-then-event-increment let it overshoot by the burst size).
 * Callers must call `releaseSubmissionSlot` if the insert then fails.
 *
 * @returns `tracked: false` when the org has no subscription row (nothing to count against).
 * @throws SUBMISSION_LIMIT_EXCEEDED when the plan is exhausted or the subscription is past due.
 */
export const reserveSubmissionSlot = async (
  organizationId: string
): Promise<{ tracked: boolean }> => {
  const subscription = await subscriptionRepository.findByOrganizationPublic(organizationId);
  if (!subscription) {
    return { tracked: false };
  }

  const limitExceeded = () =>
    createGraphQLError(
      'Form submission limit exceeded for this organization subscription plan',
      GRAPHQL_ERROR_CODES.SUBMISSION_LIMIT_EXCEEDED
    );

  if (!isBillingEnabled()) {
    // Self-hosted: still count submissions, never cap them.
    await subscriptionRepository.reserveSubmissionSlot(organizationId, null);
    return { tracked: true };
  }

  if (subscription.status === 'past_due') {
    throw limitExceeded();
  }

  // Same effective-limit rule as checkUsageExceeded: a cancelled/expired plan falls back to free.
  const isCancelledOrExpired = subscription.status === 'cancelled' || subscription.status === 'expired';
  let limit = subscription.submissionsLimit;
  if (isCancelledOrExpired) {
    const floor = await getFloorLimits();
    if (!floor) throw limitExceeded();
    limit = floor.submissions;
  }

  const { count } = await subscriptionRepository.reserveSubmissionSlot(organizationId, limit);
  if (count === 0) {
    throw limitExceeded();
  }
  return { tracked: true };
};

/** Give back a slot taken by `reserveSubmissionSlot` when the response was not stored. */
export const releaseSubmissionSlot = async (organizationId: string): Promise<void> => {
  try {
    await subscriptionRepository.releaseSubmissionSlot(organizationId);
  } catch (error) {
    // Over-counting by one is the safe failure direction; never mask the original error.
    logger.error('[Usage Service] Failed to release submission slot:', error);
  }
};

/**
 * React to a stored submission. The counter was already incremented atomically by
 * `reserveSubmissionSlot`, so this only raises the warning / exceeded notifications.
 *
 * @param organizationId - ID of the organization
 * @param formId - ID of the form
 */
export const trackFormSubmission = async (
  organizationId: string,
  formId: string
): Promise<void> => {
  const subscription = await subscriptionRepository.findByOrganizationPublic(organizationId);

  if (!subscription) {
    logger.warn('[Usage Service] No subscription found for organization:', organizationId);
    return;
  }

  checkUsageLimits(
    organizationId,
    formId,
    'submissions',
    subscription.submissionsUsed,
    subscription.submissionsLimit
  );
};

/**
 * Track an email sent as a result of form-submission activity
 * Increments the emailsUsed counter and checks limits
 *
 * @param organizationId - ID of the organization
 * @param formId - ID of the form the email is associated with
 */
export const trackEmailSent = async (
  organizationId: string,
  formId: string
): Promise<void> => {
  // Get current subscription
  const subscription = await prisma.subscription.findUnique({
    where: { organizationId },
  });

  if (!subscription) {
    logger.warn('[Usage Service] No subscription found for organization:', organizationId);
    return;
  }

  // Increment emails counter
  const updatedSubscription = await prisma.subscription.update({
    where: { organizationId },
    data: {
      emailsUsed: {
        increment: 1,
      },
    },
  });

  // Check if we need to emit warning or exceeded events
  checkUsageLimits(
    organizationId,
    formId,
    'emails',
    updatedSubscription.emailsUsed,
    updatedSubscription.emailsLimit
  );
};

/**
 * Check usage against limits and emit appropriate events
 *
 * @param organizationId - ID of the organization
 * @param formId - ID of the form
 * @param usageType - Type of usage ('views', 'submissions', or 'emails')
 * @param current - Current usage count
 * @param limit - Usage limit (null = unlimited)
 */
const checkUsageLimits = (
  organizationId: string,
  formId: string,
  usageType: 'views' | 'submissions' | 'emails',
  current: number,
  limit: number | null
): void => {
  // Unlimited usage - no limits to check
  if (limit === null) {
    return;
  }

  // Product analytics: counters move by one and reset each billing period, so a threshold is
  // crossed exactly once per limit per period (submissions read the counter after an atomic
  // reserve, so a burst can at worst repeat or skip a crossing).
  const crossed = usageThresholdCrossed(current - 1, current, limit);
  if (crossed !== null) {
    trackOrgEvent('limit_reached', organizationId, {
      properties: { limit: usageType, percent: crossed, used: current, cap: limit, form_id: formId },
    });
  }

  // Calculate usage percentage
  const percentage = (current / limit) * 100;

  // Emit exceeded event if over limit
  if (current > limit) {
    emitUsageLimitExceeded(organizationId, formId, usageType, current, limit);
    return;
  }

  // Emit warning event if approaching limit
  if (percentage >= WARNING_THRESHOLD) {
    emitUsageLimitReached(organizationId, formId, usageType, current, limit, percentage);
  }
};

/**
 * Check if organization has exceeded usage limits
 * Used for enforcement before allowing actions
 *
 * @param organizationId - ID of the organization
 * @returns Object indicating if views or submissions are exceeded
 */
export const checkUsageExceeded = async (
  organizationId: string
): Promise<{
  viewsExceeded: boolean;
  submissionsExceeded: boolean;
  emailsExceeded: boolean;
}> => {
  // Self-hosted: no plan caps, whatever limits an imported row may still carry.
  if (!isBillingEnabled()) {
    return { viewsExceeded: false, submissionsExceeded: false, emailsExceeded: false };
  }

  const subscription = await subscriptionRepository.findByOrganizationPublic(organizationId);

  if (!subscription) {
    // No subscription = free plan with limits
    return {
      viewsExceeded: false,
      submissionsExceeded: false,
      emailsExceeded: false,
    };
  }

  // A past_due subscription means the last payment failed. Block views, submissions,
  // and emails until payment recovers — consistent enforcement across all usage types.
  const isPastDue = subscription.status === 'past_due';

  // A cancelled/expired subscription keeps whatever viewsLimit/submissionsLimit/emailsLimit
  // it last synced from Chargebee (cancellation doesn't change which plan item was on the
  // subscription), so without this the org would retain paid-tier limits indefinitely.
  // Fall back to the free plan's limits instead — mirrors the AI-credits enforcement in
  // aiUsageService.ts.
  const isCancelledOrExpired = subscription.status === 'cancelled' || subscription.status === 'expired';
  let viewsLimit = subscription.viewsLimit;
  let submissionsLimit = subscription.submissionsLimit;
  let emailsLimit = subscription.emailsLimit;
  if (isCancelledOrExpired) {
    const floor = await getFloorLimits();
    if (!floor) {
      return { viewsExceeded: true, submissionsExceeded: true, emailsExceeded: true };
    }
    viewsLimit = floor.views;
    submissionsLimit = floor.submissions;
    emailsLimit = floor.emails;
  }

  return {
    viewsExceeded: isPastDue || (viewsLimit !== null && subscription.viewsUsed >= viewsLimit),
    submissionsExceeded:
      isPastDue || (submissionsLimit !== null && subscription.submissionsUsed >= submissionsLimit),
    emailsExceeded: isPastDue || (emailsLimit !== null && subscription.emailsUsed >= emailsLimit),
  };
};

/**
 * How many emails an organization can still send this billing period. Unlike
 * `checkUsageExceeded`'s `emailsExceeded` (a point-in-time "have we already hit the limit?"
 * check, meant for gating a single send), this is for callers that need to send a WHOLE BATCH in
 * one go — e.g. a schedule automation's per-response digest send, which can email one response at
 * a time inside a loop with no per-send DB round-trip to re-check remaining quota. Reserving the
 * batch length against this upfront (rather than only checking "have we already exceeded?" once
 * before the loop) prevents a batch from blowing well past the plan's limit when the org was
 * close to it going in.
 *
 * Reuses the exact same past-due/cancelled-plan fallback semantics as `checkUsageExceeded` so the
 * two never silently disagree about whether an org's emails are blocked.
 */
export const getRemainingEmailQuota = async (
  organizationId: string
): Promise<{ remaining: number | null; exceeded: boolean }> => {
  if (!isBillingEnabled()) {
    return { remaining: null, exceeded: false };
  }

  const subscription = await subscriptionRepository.findByOrganizationPublic(organizationId);

  if (!subscription) {
    return { remaining: null, exceeded: false };
  }

  const isPastDue = subscription.status === 'past_due';
  if (isPastDue) {
    return { remaining: 0, exceeded: true };
  }

  const isCancelledOrExpired = subscription.status === 'cancelled' || subscription.status === 'expired';
  let emailsLimit = subscription.emailsLimit;
  if (isCancelledOrExpired) {
    const floor = await getFloorLimits();
    if (!floor) return { remaining: 0, exceeded: true };
    emailsLimit = floor.emails;
  }
  if (emailsLimit === null) {
    return { remaining: null, exceeded: false };
  }

  const remaining = Math.max(0, emailsLimit - subscription.emailsUsed);
  return { remaining, exceeded: remaining === 0 };
};

/**
 * Get current usage for an organization
 *
 * @param organizationId - ID of the organization
 * @returns Current usage and limits
 */
export const getUsage = async (organizationId: string) => {
  const subscription = await subscriptionRepository.findByOrganizationPublic(organizationId);

  if (!subscription) {
    return null;
  }

  return {
    views: {
      used: subscription.viewsUsed,
      limit: subscription.viewsLimit,
      unlimited: subscription.viewsLimit === null,
    },
    submissions: {
      used: subscription.submissionsUsed,
      limit: subscription.submissionsLimit,
      unlimited: subscription.submissionsLimit === null,
    },
    emails: {
      used: subscription.emailsUsed,
      limit: subscription.emailsLimit,
      unlimited: subscription.emailsLimit === null,
    },
    planId: subscription.planId,
    status: subscription.status,
  };
};

/**
 * Reset usage counters for a new billing period
 * Called by webhook handler when Chargebee sends billing period renewal
 *
 * @param organizationId - ID of the organization
 * @param periodStart - Start of new billing period
 * @param periodEnd - End of new billing period
 */
export const resetUsageCounters = async (
  organizationId: string,
  periodStart: Date,
  periodEnd: Date
): Promise<void> => {
  await prisma.subscription.update({
    where: { organizationId },
    data: {
      viewsUsed: 0,
      submissionsUsed: 0,
      emailsUsed: 0,
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
    },
  });

  logger.info('[Usage Service] Usage counters reset for organization:', organizationId);
};
