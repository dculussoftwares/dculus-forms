import { describeChargebeeEvent, type SubscriptionSyncResult } from '../lib/productAnalyticsEvents.js';
import { trackServerEvent } from '../lib/productAnalytics.js';
import Chargebee from 'chargebee';
import { resetUsageCounters } from '../subscriptions/usageService.js';
import { subscriptionRepository, organizationRepository } from '../repositories/index.js';
import { logger } from '../lib/logger.js';
import { sendEmail } from './emailService.js';
import * as Sentry from '@sentry/node';
import { PlanLimitsUnavailableError, type PlanLimits } from '../lib/planLimits.js';
import { invalidateAIBudgetCache } from './aiUsageService.js';

/**
 * Chargebee Service
 * Wrapper service for Chargebee API operations
 */

// Initialize Chargebee SDK
const chargebee = new Chargebee({
  site: process.env.CHARGEBEE_SITE!,
  apiKey: process.env.CHARGEBEE_API_KEY!,
});

// Chargebee returns unlimited entitlement values as the string "Unlimited"
// (capital U) in live responses; some fixtures/tests use lowercase. Compare
// case-insensitively so both are treated as "no limit".
const isUnlimited = (v: unknown): boolean => String(v).toLowerCase() === 'unlimited';

const entitlementToLimit = (v: unknown): number | null => {
  if (v == null || isUnlimited(v)) return null;
  const parsed = parseInt(String(v), 10);
  // `0` is a valid explicit cap (see setEnterpriseSubscription) — don't let
  // `parsed || null` fall through to "unlimited" for a genuine zero.
  return Number.isNaN(parsed) ? null : parsed;
};

/**
 * Returns a plan's limits as defined by its Chargebee entitlements (via the plans
 * cache, then the full admin catalog for hidden/archived plans).
 *
 * There is NO hardcoded fallback: if Chargebee cannot supply the plan's limits this
 * throws PlanLimitsUnavailableError and the caller decides how to fail (usage
 * enforcement fails closed; webhook sync leaves the stored limits untouched).
 */
export const getPlanLimits = async (planId: string): Promise<PlanLimits> => {
  try {
    const plans = await getAvailablePlans();
    const plan = plans.find((p: any) => p.id === planId);
    if (plan?.features && Object.keys(plan.features).length > 0) {
      return {
        views: plan.features.views ?? null,
        submissions: plan.features.submissions ?? null,
        emails: plan.features.emails ?? null,
        aiCredits: plan.features.aiCredits ?? null,
      };
    }
    // Not on the public list — the plan may be hidden from the pricing page
    // (enabled_for_checkout: false) or archived but still assigned to orgs.
    // Look it up in the full admin catalog before giving up.
    const catalogEntry = (await getAdminPlanCatalog()).find((p) => p.id === planId);
    if (catalogEntry) return catalogEntry.limits;
  } catch (error) {
    throw new PlanLimitsUnavailableError(planId, error);
  }
  throw new PlanLimitsUnavailableError(planId);
};

/**
 * Per-unit limit grants of a Chargebee add-on item price (e.g. "+10,000
 * submissions"). The grant is the add-on price's own entitlement for the same
 * feature ids the plans use; the subscription's add-on quantity multiplies it.
 */
const getAddonUnitLimits = async (addonItemPriceId: string): Promise<Partial<PlanLimits>> => {
  const result: any = await chargebee.entitlement.list({
    entity_id: { is: addonItemPriceId },
    limit: 100,
  } as any);
  const byFeature: Record<string, unknown> = {};
  for (const entry of result.list ?? []) {
    byFeature[entry.entitlement.feature_id] = entry.entitlement.value;
  }
  const grant = (featureId: string): number | undefined => {
    const v = entitlementToLimit(byFeature[featureId]);
    return v == null ? undefined : v;
  };
  return {
    views: grant(PLAN_FEATURE_IDS.views),
    submissions: grant(PLAN_FEATURE_IDS.submissions),
    emails: grant(PLAN_FEATURE_IDS.emails),
    aiCredits: grant(PLAN_FEATURE_IDS.aiCredits),
  };
};

/**
 * Plan limits plus the capacity bought through add-on items on the subscription.
 * An unlimited (null) plan limit stays unlimited; add-ons only raise finite caps.
 */
export const applyAddonsToLimits = async (
  base: PlanLimits,
  subscriptionItems: any[] | undefined
): Promise<PlanLimits> => {
  const addons = (subscriptionItems ?? []).filter((i) => i?.item_type === 'addon');
  if (addons.length === 0) return base;

  const extra = { views: 0, submissions: 0, emails: 0, aiCredits: 0 };
  for (const addon of addons) {
    const quantity = Number(addon.quantity ?? 1);
    if (!addon.item_price_id || !Number.isFinite(quantity) || quantity <= 0) continue;
    const unit = await getAddonUnitLimits(addon.item_price_id);
    for (const key of Object.keys(extra) as (keyof PlanLimits)[]) {
      extra[key] += (unit[key] ?? 0) * quantity;
    }
  }
  return {
    views: base.views == null ? null : base.views + extra.views,
    submissions: base.submissions == null ? null : base.submissions + extra.submissions,
    emails: base.emails == null ? null : base.emails + extra.emails,
    aiCredits: base.aiCredits == null ? null : base.aiCredits + extra.aiCredits,
  };
};

/**
 * Create a Chargebee customer for an organization
 */
export const createChargebeeCustomer = async (
  organizationId: string,
  organizationName: string,
  email: string
): Promise<string> => {
  try {
    const result = await chargebee.customer.create({
      id: `org_${organizationId}`,
      email,
      first_name: organizationName,
      company: organizationName,
    } as any);

    return result.customer.id;
  } catch (error: any) {
    logger.error('[Chargebee Service] Error creating customer:', error);
    throw new Error(`Failed to create Chargebee customer: ${error.message}`);
  }
};

const isResourceNotFound = (error: any): boolean =>
  (error?.api_error_code ?? error?.error_code) === 'resource_not_found';

/**
 * True when Chargebee no longer has the subscription (e.g. deleted from the dashboard
 * and the webhook never arrived). Any other failure is rethrown.
 */
export const isChargebeeSubscriptionMissing = async (subscriptionId: string): Promise<boolean> => {
  try {
    await chargebee.subscription.retrieve(subscriptionId);
    return false;
  } catch (error: any) {
    if (isResourceNotFound(error)) return true;
    throw error;
  }
};

/**
 * Recreate the organization's customer if Chargebee no longer has it. Checkout would
 * otherwise create one with a random id, and webhooks find the organization by the
 * `org_<id>` customer id, so the payment would never reach the organization.
 */
export const ensureChargebeeCustomer = async (
  organizationId: string,
  organizationName: string,
  email: string
): Promise<void> => {
  try {
    await chargebee.customer.retrieve(`org_${organizationId}`);
  } catch (error: any) {
    if (!isResourceNotFound(error)) throw error;
    await createChargebeeCustomer(organizationId, organizationName, email);
  }
};

/**
 * Create a free subscription for an organization
 * Called when a new organization is created
 *
 * The free plan now HAS a real, $0 Chargebee subscription (created with
 * auto_collection: 'off' since there is no payment method on file) so that
 * monthly renewal webhooks fire and reset usage counters, the same as paid
 * plans. If Chargebee is unreachable, we still create the local subscription
 * record with chargebeeSubscriptionId: null — billing being down must never
 * block organization creation.
 */
export const createFreeSubscription = async (
  organizationId: string,
  chargebeeCustomerId: string
): Promise<void> => {
  try {
    const now = new Date();
    const periodEnd = new Date();
    periodEnd.setMonth(periodEnd.getMonth() + 1); // Free plan is monthly

    let chargebeeSubscriptionId: string | null = null;
    let currentPeriodStart = now;
    let currentPeriodEnd = periodEnd;

    try {
      const result: any = await chargebee.subscription.createWithItems(chargebeeCustomerId, {
        subscription_items: [{ item_price_id: 'free-usd-monthly', quantity: 1 }],
        auto_collection: 'off',
      } as any);

      chargebeeSubscriptionId = result.subscription.id;
      if (result.subscription.current_term_start && result.subscription.current_term_end) {
        currentPeriodStart = new Date(result.subscription.current_term_start * 1000);
        currentPeriodEnd = new Date(result.subscription.current_term_end * 1000);
      }
    } catch (chargebeeError: any) {
      // Fail open: do not let a Chargebee outage block organization creation.
      Sentry.captureException(chargebeeError);
      logger.error(
        '[Chargebee Service] Error creating $0 Chargebee subscription for free plan:',
        chargebeeError
      );
    }

    const freeLimits = await getPlanLimits('free');

    await subscriptionRepository.createSubscription({
      id: `sub_${organizationId}`,
      organizationId,
      chargebeeCustomerId,
      chargebeeSubscriptionId,
      planId: 'free',
      status: 'active',
      viewsUsed: 0,
      submissionsUsed: 0,
      emailsUsed: 0,
      viewsLimit: freeLimits.views,
      submissionsLimit: freeLimits.submissions,
      emailsLimit: freeLimits.emails,
      aiCreditsLimit: freeLimits.aiCredits,
      currentPeriodStart,
      currentPeriodEnd,
    });

    logger.info('[Chargebee Service] Created free subscription for organization:', organizationId);
  } catch (error: any) {
    logger.error('[Chargebee Service] Error creating free subscription:', error);
    throw new Error(`Failed to create free subscription: ${error.message}`);
  }
};

// Enterprise item prices use pricing_model: 'per_unit' (same convention as
// every catalog item price, see createOrUpdatePlanPrice). Chargebee's hosted
// checkout shows an editable quantity selector by default for per_unit prices,
// and the charge is unit_price × quantity — so a payer bumping quantity from
// 1 to 2 on an enterprise checkout would double the negotiated invoice. This
// best-effort call sets Chargebee's documented per-item-price quantity lock
// (metadata.quantity_meta, type 'fixed', values [1]) so the checkout widget
// pins quantity to 1 when rendering this item price. NOTE: this metadata is
// only honored by Chargebee's hosted page if the site-wide toggle "Customize
// plan/addon quantity based on meta configuration" (Settings → Configure
// Chargebee → Checkout & Self-Serve Portal → Advanced settings) is enabled —
// that toggle has no API equivalent and must be turned on once, manually, in
// the Chargebee dashboard. Fail closed: if the lock can't be applied (e.g.
// insufficient API key permissions), abort checkout creation rather than open
// a hosted page where the payer could edit the quantity and change the amount.
const lockEnterpriseItemPriceQuantity = async (itemPriceId: string): Promise<void> => {
  try {
    await chargebee.itemPrice.update(itemPriceId, {
      metadata: { quantity_meta: { type: 'fixed', values: [1] } },
    } as any);
  } catch (error: any) {
    logger.error(
      `[Chargebee Service] Could not lock quantity on item price ${itemPriceId}:`,
      error
    );
    throw new Error(
      `Failed to lock checkout quantity on item price ${itemPriceId} — checkout not created`
    );
  }
};

// Shared by the initial paid-deal checkout (setEnterpriseSubscription) and by
// getEnterpriseCheckoutUrl (regenerating a fresh page for an org still
// awaiting payment — Chargebee hosted pages expire, so we never persist and
// reuse a URL, only the deal terms needed to recreate it).
const buildEnterpriseCheckoutUrl = async (
  chargebeeSubscriptionId: string,
  itemPriceId: string,
  priceInSmallestUnit: number
): Promise<{ url: string; id: string }> => {
  await lockEnterpriseItemPriceQuantity(itemPriceId);

  const baseUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
  logger.info('[Chargebee Service] Creating enterprise checkout hosted page', {
    chargebeeSubscriptionId,
    itemPriceId,
    redirectBaseUrl: baseUrl,
    frontendUrlSet: Boolean(process.env.FRONTEND_URL),
  });
  const result: any = await chargebee.hostedPage.checkoutExistingForItems({
    subscription: { id: chargebeeSubscriptionId, auto_collection: 'on' },
    subscription_items: [{ item_price_id: itemPriceId, unit_price: priceInSmallestUnit, quantity: 1 }],
    replace_items_list: true,
    redirect_url: `${baseUrl}/subscription/success`,
    cancel_url: `${baseUrl}/subscription/cancel`,
  } as any);
  return { url: result.hosted_page.url, id: result.hosted_page.id };
};

/**
 * Regenerate a Chargebee checkout hosted page for an organization's pending
 * (unpaid) Enterprise deal — called on demand by the org owner from form-app,
 * since the admin-generated hosted page is never persisted (it expires) and
 * the org would otherwise have no self-serve way to complete payment except
 * the link an admin copies/emails manually.
 *
 * Only valid while `enterprisePendingActivation` is true, i.e. a paid deal was
 * set but checkout has never been completed. Once checkout succeeds, the
 * resulting webhook flips this flag off (see syncSubscriptionFromWebhook) —
 * after that, a later past_due is ordinary dunning and should go through the
 * normal billing portal (createPortalSession), not this function.
 */
export const getEnterpriseCheckoutUrl = async (
  organizationId: string
): Promise<{ url: string; hostedPageId: string }> => {
  const subscription = await subscriptionRepository.findUnique({ where: { organizationId } });
  if (!subscription) {
    throw new Error(`No subscription found for organization ${organizationId}`);
  }
  if (subscription.planId !== 'enterprise' || !subscription.enterprisePendingActivation) {
    throw new Error('No pending enterprise payment for this organization');
  }
  if (!subscription.chargebeeSubscriptionId) {
    throw new Error('Organization has no Chargebee subscription');
  }
  if (
    !subscription.enterpriseCurrency ||
    !subscription.enterprisePeriod ||
    subscription.enterprisePriceInSmallestUnit == null
  ) {
    // Shouldn't happen — set alongside enterprisePendingActivation in the same
    // write. Surface clearly rather than generating a checkout for $0/wrong plan.
    throw new Error('Enterprise deal terms are missing for this organization — contact support');
  }

  const itemPriceId = `enterprise-${subscription.enterpriseCurrency.toLowerCase()}-${subscription.enterprisePeriod}`;

  try {
    const { url, id } = await buildEnterpriseCheckoutUrl(
      subscription.chargebeeSubscriptionId,
      itemPriceId,
      subscription.enterprisePriceInSmallestUnit
    );
    return { url, hostedPageId: id };
  } catch (error: any) {
    logger.error('[Chargebee Service] Error regenerating enterprise checkout page:', error);
    throw new Error(`Failed to create enterprise checkout page: ${error.message}`);
  }
};

/**
 * Set a negotiated Enterprise deal for an organization — pay-to-activate.
 *
 * Paid deals (price > 0): a Chargebee hosted checkout page is generated for
 * the negotiated price (unit_price override on the shared enterprise item).
 * The local Subscription row is immediately switched to planId 'enterprise'
 * with the admin-set limits and status 'past_due' — the blocked state enforced
 * by usage checks — so the org is DISABLED until the customer completes
 * checkout. Completing checkout charges their card, saves it, and turns
 * auto_collection on; the resulting webhook flips the org to active, and every
 * renewal auto-charges (failures go back to past_due via handlePaymentFailed).
 * The checkout link is emailed to the org owner and returned for the admin to
 * share.
 *
 * $0 deals need no payment: the subscription is switched directly via
 * updateForItems (auto_collection off) and activated immediately.
 *
 * Unlike catalog plans, enterprise limits are never re-derived from Chargebee
 * entitlements (see syncSubscriptionFromWebhook) — they are authoritative in
 * Postgres from the moment an admin sets them. `null` for any limit means
 * unlimited; `0` is a valid explicit cap.
 *
 * If the Chargebee call fails, Postgres is left untouched — never leave an org
 * with a mismatched local/remote plan.
 */
export const setEnterpriseSubscription = async (
  organizationId: string,
  params: {
    currency: 'USD' | 'INR';
    period: 'monthly' | 'yearly';
    priceInSmallestUnit: number;
    viewsLimit: number | null;
    submissionsLimit: number | null;
    emailsLimit: number | null;
    aiCreditsLimit: number | null;
  }
): Promise<{ checkoutUrl: string | null }> => {
  const {
    currency,
    period,
    priceInSmallestUnit,
    viewsLimit,
    submissionsLimit,
    emailsLimit,
    aiCreditsLimit,
  } = params;

  const subscription = await subscriptionRepository.findUnique({ where: { organizationId } });
  if (!subscription) {
    throw new Error(`No subscription found for organization ${organizationId}`);
  }
  if (!subscription.chargebeeSubscriptionId) {
    throw new Error('Organization has no Chargebee subscription to convert to enterprise');
  }

  const itemPriceId = `enterprise-${currency.toLowerCase()}-${period}`;

  // $0 deals: nothing to collect — switch the subscription directly and activate.
  if (priceInSmallestUnit === 0) {
    let currentPeriodStart = subscription.currentPeriodStart;
    let currentPeriodEnd = subscription.currentPeriodEnd;

    try {
      const result: any = await chargebee.subscription.updateForItems(
        subscription.chargebeeSubscriptionId,
        {
          subscription_items: [{ item_price_id: itemPriceId, unit_price: 0, quantity: 1 }],
          replace_items_list: true,
          auto_collection: 'off',
        } as any
      );

      if (result.subscription?.current_term_start && result.subscription?.current_term_end) {
        currentPeriodStart = new Date(result.subscription.current_term_start * 1000);
        currentPeriodEnd = new Date(result.subscription.current_term_end * 1000);
      }
    } catch (error: any) {
      logger.error('[Chargebee Service] Error updating subscription to enterprise plan:', error);
      throw new Error(`Failed to update Chargebee subscription: ${error.message}`);
    }

    await subscriptionRepository.update({
      where: { organizationId },
      data: {
        planId: 'enterprise',
        status: 'active',
        viewsLimit,
        submissionsLimit,
        emailsLimit,
        aiCreditsLimit,
        currentPeriodStart,
        currentPeriodEnd,
        enterpriseCurrency: currency,
        enterprisePeriod: period,
        enterprisePriceInSmallestUnit: priceInSmallestUnit,
        enterprisePendingActivation: false,
      },
    });

    logger.info('[Chargebee Service] Set $0 enterprise subscription for organization:', organizationId);
    return { checkoutUrl: null };
  }

  // Paid deals: generate a hosted checkout for the negotiated price. The
  // Chargebee subscription is only switched when the customer pays.
  let checkoutUrl: string;
  try {
    const result = await buildEnterpriseCheckoutUrl(
      subscription.chargebeeSubscriptionId,
      itemPriceId,
      priceInSmallestUnit
    );
    checkoutUrl = result.url;
  } catch (error: any) {
    logger.error('[Chargebee Service] Error creating enterprise checkout page:', error);
    throw new Error(`Failed to create enterprise checkout page: ${error.message}`);
  }

  // Block the org until payment: past_due is the status usage checks enforce
  // (views, submissions, and AI credits are all rejected). The webhook fired
  // by a completed checkout flips this to active while preserving these limits.
  // enterprisePendingActivation lets the org owner regenerate this checkout page
  // themselves later (getEnterpriseCheckoutUrl) without needing the admin to
  // resend the (expiring) hosted page link.
  await subscriptionRepository.update({
    where: { organizationId },
    data: {
      planId: 'enterprise',
      status: 'past_due',
      viewsLimit,
      submissionsLimit,
      emailsLimit,
      aiCreditsLimit,
      enterpriseCurrency: currency,
      enterprisePeriod: period,
      enterprisePriceInSmallestUnit: priceInSmallestUnit,
      enterprisePendingActivation: true,
    },
  });

  // Best-effort: email the payment link to the org owner. A failure here must
  // not fail the assignment — the admin still gets the URL to share manually.
  try {
    const org = await organizationRepository.findUnique({
      where: { id: organizationId },
      include: {
        members: {
          where: { role: 'owner' },
          include: { user: { select: { email: true, name: true } } },
          take: 1,
        },
      },
    });
    const owner = org?.members[0]?.user;
    if (owner?.email) {
      const amount = (priceInSmallestUnit / 100).toFixed(2);
      await sendEmail({
        to: owner.email,
        subject: 'Action required: complete payment for your Dculus Forms Enterprise plan',
        html: `<p>Hi ${owner.name || 'there'},</p>
<p>Your <strong>${org?.name}</strong> organization has been set up on a Dculus Forms Enterprise plan at <strong>${currency} ${amount}</strong> per ${period === 'yearly' ? 'year' : 'month'}.</p>
<p>Your account will be activated as soon as payment is completed. Future renewals will be charged automatically to the card you provide.</p>
<p><a href="${checkoutUrl}">Complete payment →</a></p>
<p>If you have any questions, please contact support.</p>`,
        text: `Hi ${owner.name || 'there'},\n\nYour ${org?.name} organization has been set up on a Dculus Forms Enterprise plan at ${currency} ${amount} per ${period === 'yearly' ? 'year' : 'month'}.\n\nYour account will be activated as soon as payment is completed: ${checkoutUrl}\n\nIf you have any questions, please contact support.`,
        analytics: { kind: 'other', organizationId },
      });
    }
  } catch (emailError: any) {
    logger.warn('[Chargebee Service] Could not email enterprise checkout link:', emailError);
  }

  logger.info(
    '[Chargebee Service] Enterprise checkout created for organization (disabled until paid):',
    organizationId
  );
  return { checkoutUrl };
};

/** Current items (plan + add-ons) on a Chargebee subscription. */
const fetchSubscriptionItems = async (subscriptionId: string): Promise<any[]> => {
  const result: any = await chargebee.subscription.retrieve(subscriptionId);
  return result?.subscription?.subscription_items ?? [];
};

/**
 * Create a Chargebee hosted page for checkout
 * Returns a URL that the user can visit to complete payment
 */
export const createCheckoutHostedPage = async (
  customerId: string,
  itemPriceId: string,
  existingSubscriptionId?: string | null
): Promise<{ url: string; id: string }> => {
  try {
    // Get base URL from environment or use default
    const baseUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    logger.info('[Chargebee Service] Creating checkout hosted page', {
      customerId,
      itemPriceId,
      existingSubscriptionId: existingSubscriptionId ?? null,
      redirectBaseUrl: baseUrl,
      frontendUrlSet: Boolean(process.env.FRONTEND_URL),
    });

    // Every org already owns a (free) Chargebee subscription. Upgrading must
    // swap the items on THAT subscription — opening a second one leaves the
    // free subscription renewing and its webhooks fighting the paid plan.
    if (existingSubscriptionId) {
      // replace_items_list swaps the whole list, so carry the org's add-ons over —
      // otherwise a plan change would silently drop capacity the customer paid for.
      const addonItems = (await fetchSubscriptionItems(existingSubscriptionId))
        .filter((item) => item?.item_type === 'addon' && item.item_price_id)
        .map((item) => ({ item_price_id: item.item_price_id, quantity: item.quantity ?? 1 }));
      const existing: any = await chargebee.hostedPage.checkoutExistingForItems({
        subscription: { id: existingSubscriptionId, auto_collection: 'on' },
        subscription_items: [{ item_price_id: itemPriceId, quantity: 1 }, ...addonItems],
        replace_items_list: true,
        redirect_url: `${baseUrl}/subscription/success`,
        cancel_url: `${baseUrl}/subscription/cancel`,
      } as any);

      return {
        url: existing.hosted_page.url!,
        id: existing.hosted_page.id!,
      };
    }

    // No Chargebee subscription yet (e.g. created during an outage) — Product Catalog 2.0
    const result = await chargebee.hostedPage.checkoutNewForItems({
      subscription_items: [
        {
          item_price_id: itemPriceId,
          quantity: 1,
        },
      ],
      customer: {
        id: customerId,
      },
      redirect_url: `${baseUrl}/subscription/success`,
      cancel_url: `${baseUrl}/subscription/cancel`,
    } as any);

    return {
      url: result.hosted_page.url!,
      id: result.hosted_page.id!,
    };
  } catch (error: any) {
    logger.error('[Chargebee Service] Error creating checkout hosted page:', error);
    // Keep Chargebee's error code so the resolver can tell a site configuration
    // problem (e.g. no payment gateway) apart from a bad request.
    throw Object.assign(new Error(`Failed to create checkout page: ${error.message}`), {
      chargebeeErrorCode: error?.error_code ?? error?.api_error_code,
    });
  }
};

/** Currency and billing period of a subscription, read from its plan item price. */
const cycleFromItems = async (
  items: any[]
): Promise<{ currency: string; period: 'month' | 'year' } | null> => {
  const planItem = items.find((item) => item?.item_type === 'plan');
  if (!planItem?.item_price_id) return null;
  const result: any = await chargebee.itemPrice.retrieve(planItem.item_price_id);
  return {
    currency: String(result?.item_price?.currency_code ?? '').toUpperCase(),
    period: result?.item_price?.period_unit === 'year' ? 'year' : 'month',
  };
};

export const getSubscriptionBillingCycle = async (
  subscriptionId: string
): Promise<{ currency: string; period: 'month' | 'year' } | null> =>
  cycleFromItems(await fetchSubscriptionItems(subscriptionId));

/**
 * Hosted checkout that adds `quantity` units of an add-on to the org's existing
 * subscription. A Chargebee subscription can only hold prices in its own currency and
 * billing period, so the matching add-on price is chosen server-side from the
 * subscription itself. Every other item (plan, add-ons already bought) is kept and an
 * add-on already on the subscription has its quantity increased.
 */
export const createAddonCheckoutHostedPage = async (
  subscriptionId: string,
  addonId: string,
  quantity: number
): Promise<{ url: string; id: string }> => {
  try {
    const baseUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    const current = await fetchSubscriptionItems(subscriptionId);
    if (current.length === 0) {
      throw new Error('The subscription has no items to add the add-on to');
    }

    const addon = (await getAvailableAddons()).find((a) => a.id === addonId);
    if (!addon) throw new Error('Add-on is not available');
    const cycle = await cycleFromItems(current);
    const price = addon.prices.find((p) => p.currency === cycle?.currency && p.period === cycle?.period);
    if (!price) {
      throw new Error("This add-on isn't offered for your plan's currency and billing period");
    }

    const items = current.map((item) => ({
      item_price_id: item.item_price_id,
      quantity: item.quantity ?? 1,
    }));
    const already = items.find((item) => item.item_price_id === price.id);
    if (already) already.quantity += quantity;
    else items.push({ item_price_id: price.id, quantity });

    const result: any = await chargebee.hostedPage.checkoutExistingForItems({
      subscription: { id: subscriptionId, auto_collection: 'on' },
      subscription_items: items,
      replace_items_list: true,
      redirect_url: `${baseUrl}/subscription/success`,
      cancel_url: `${baseUrl}/subscription/cancel`,
    } as any);
    return { url: result.hosted_page.url!, id: result.hosted_page.id! };
  } catch (error: any) {
    logger.error('[Chargebee Service] Error creating add-on checkout hosted page:', error);
    throw new Error(`Failed to create add-on checkout page: ${error.message}`);
  }
};

/**
 * Create a Chargebee portal session
 * Returns a URL for the customer to manage their subscription
 */
export const createPortalSession = async (customerId: string): Promise<string> => {
  try {
    const result = await chargebee.portalSession.create({
      customer: {
        id: customerId,
      },
    } as any);

    return result.portal_session.access_url;
  } catch (error: any) {
    logger.error('[Chargebee Service] Error creating portal session:', error);
    throw new Error(`Failed to create portal session: ${error.message}`);
  }
};

/**
 * Retrieve subscription details from Chargebee
 */
export const getChargebeeSubscription = async (subscriptionId: string) => {
  try {
    const result = await chargebee.subscription.retrieve(subscriptionId);
    return result.subscription;
  } catch (error: any) {
    logger.error('[Chargebee Service] Error retrieving subscription:', error);
    throw new Error(`Failed to retrieve subscription: ${error.message}`);
  }
};

/**
 * Cancel a Chargebee subscription
 */
export const cancelChargebeeSubscription = async (
  subscriptionId: string,
  endOfTerm: boolean = true
): Promise<void> => {
  try {
    await chargebee.subscription.cancelForItems(subscriptionId, {
      end_of_term: endOfTerm,
    } as any);

    logger.info('[Chargebee Service] Cancelled subscription:', subscriptionId);
  } catch (error: any) {
    logger.error('[Chargebee Service] Error cancelling subscription:', error);
    throw new Error(`Failed to cancel subscription: ${error.message}`);
  }
};

/**
 * Cancel a subscription now (not at term end), for an organization that is being
 * deleted. A subscription Chargebee no longer has, or one that is already
 * cancelled, counts as done; any other failure throws.
 */
export const cancelSubscriptionImmediately = async (subscriptionId: string): Promise<void> => {
  try {
    await chargebee.subscription.cancelForItems(subscriptionId, { end_of_term: false } as any);
    logger.info('[Chargebee Service] Cancelled subscription immediately:', subscriptionId);
  } catch (error: any) {
    const code = error?.api_error_code;
    if (code === 'resource_not_found') {
      logger.warn('[Chargebee Service] Subscription not in Chargebee; nothing to cancel', { subscriptionId });
      return;
    }
    // invalid_state_for_request covers more than "already cancelled": confirm it.
    if (code === 'invalid_state_for_request') {
      const current: any = await chargebee.subscription.retrieve(subscriptionId).catch(() => null);
      if (current?.subscription?.status === 'cancelled') {
        logger.warn('[Chargebee Service] Subscription already cancelled', { subscriptionId });
        return;
      }
    }
    logger.error('[Chargebee Service] Error cancelling subscription:', error);
    throw new Error(`Failed to cancel subscription: ${error.message}`);
  }
};

/**
 * Reactivate a cancelled Chargebee subscription
 */
export const reactivateChargebeeSubscription = async (
  subscriptionId: string
): Promise<void> => {
  try {
    await chargebee.subscription.reactivate(subscriptionId);
    logger.info('[Chargebee Service] Reactivated subscription:', subscriptionId);
  } catch (error: any) {
    logger.error('[Chargebee Service] Error reactivating subscription:', error);
    throw new Error(`Failed to reactivate subscription: ${error.message}`);
  }
};

export type { SubscriptionSyncResult };

export interface SubscriptionSyncOptions {
  /**
   * The event intentionally replaces the stored Chargebee subscription (a
   * creation event, or a verified checkout). Without it, events for any
   * subscription other than the stored one are ignored.
   */
  allowTakeover?: boolean;
  /** Chargebee `occurred_at` of the triggering event; older-than-applied events are ignored. */
  occurredAt?: Date;
  /** The event proves the outstanding invoice was paid (`payment_succeeded`), so `past_due` may clear. */
  clearPastDue?: boolean;
  /** Override the status derived from Chargebee (e.g. `subscription_deleted`). */
  forceStatus?: 'cancelled' | 'expired';
}

/** True when an event is older than the newest one already applied to the row. */
const isStaleWebhookEvent = (
  existing: { lastWebhookEventAt?: Date | null } | null | undefined,
  occurredAt?: Date
): boolean =>
  Boolean(occurredAt && existing?.lastWebhookEventAt && occurredAt < existing.lastWebhookEventAt);

const DEAD_LOCAL_STATUSES = ['cancelled', 'expired'];

/**
 * An org has one authoritative Chargebee subscription (`chargebeeSubscriptionId`).
 * Events for a different subscription — e.g. renewals of the free subscription
 * left over after an upgrade — must not overwrite the paid plan or reset usage.
 * A different subscription may only take over when the row has none yet, when
 * the stored one is already dead locally, or when explicitly allowed (creation
 * event / verified checkout) and the incoming subscription is not cancelled.
 */
const isForeignSubscriptionEvent = (
  existing: { chargebeeSubscriptionId?: string | null; status?: string | null } | null | undefined,
  subscriptionData: { id?: string; status?: string },
  options: SubscriptionSyncOptions = {}
): boolean => {
  const storedId = existing?.chargebeeSubscriptionId;
  if (!storedId || !subscriptionData.id || storedId === subscriptionData.id) return false;
  if (subscriptionData.status === 'cancelled') return true;
  if (options.allowTakeover) return false;
  return !DEAD_LOCAL_STATUSES.includes(existing?.status ?? '');
};

/**
 * Sync subscription from Chargebee webhook event
 * Updates local subscription record based on Chargebee event.
 * Returns what changed on the organization's row, or undefined when the event was ignored
 * (stale, foreign, deleted organization, pending enterprise checkout).
 */
export const syncSubscriptionFromWebhook = async (
  subscriptionData: any,
  options: SubscriptionSyncOptions = {}
): Promise<SubscriptionSyncResult | undefined> => {
  try {
    const customerId = subscriptionData.customer_id;
    if (typeof customerId !== 'string' || !customerId) {
      logger.warn('[Chargebee Service] Ignoring subscription event without a customer id');
      return;
    }
    const organizationId = customerId.replace('org_', '');

    const existing = await subscriptionRepository.findUnique({ where: { organizationId } });
    // The organization was deleted (e.g. with its last member): its cancellation
    // event has nothing to update, and creating a row for it would fail.
    if (!existing && !(await organizationRepository.findUnique({ where: { id: organizationId }, select: { id: true } }))) {
      logger.warn('[Chargebee Service] Ignoring subscription event for a deleted organization', { organizationId });
      return;
    }
    if (isStaleWebhookEvent(existing, options.occurredAt)) {
      logger.warn('[Chargebee Service] Ignoring stale subscription event', {
        organizationId,
        eventSubscriptionId: subscriptionData.id,
      });
      return;
    }
    if (isForeignSubscriptionEvent(existing, subscriptionData, options)) {
      logger.warn(
        '[Chargebee Service] Ignoring event for a subscription that is not the organization\'s current one',
        {
          organizationId,
          eventSubscriptionId: subscriptionData.id,
          storedSubscriptionId: existing?.chargebeeSubscriptionId,
        }
      );
      return;
    }

    // Determine plan ID from item_id (stable plan identifier, no currency/period
    // suffix). Plans are created dynamically from the admin app, so any item_id is
    // a valid planId — no hardcoded whitelist. Falls back to item_price_id with the
    // trailing -{currency}-{period} stripped (handles multi-word ids like "pro-plus")
    // only when item_id is absent.
    let planId = 'free';
    const firstItem = subscriptionData.subscription_items?.[0];
    if (firstItem) {
      const itemId = String(firstItem.item_id ?? '').toLowerCase();
      if (itemId) {
        planId = itemId;
      } else {
        const itemPriceId = String(firstItem.item_price_id ?? '').toLowerCase();
        const stripped = itemPriceId.replace(/-(usd|inr)-(monthly|yearly)$/, '');
        if (stripped) planId = stripped;
      }
    }

    // A pending enterprise deal (planId 'enterprise' + status 'past_due', set by
    // setEnterpriseSubscription while awaiting checkout payment) must not be
    // clobbered by webhooks still referencing the org's PREVIOUS plan — e.g. a
    // renewal of the old free subscription would otherwise flip the org back to
    // active with catalog limits, un-blocking it before payment. The pending
    // state only resolves via an enterprise webhook (checkout completed) or an
    // admin re-assigning a plan.
    if (planId !== 'enterprise') {
      if (existing?.planId === 'enterprise' && existing.status === 'past_due') {
        logger.info(
          '[Chargebee Service] Skipping webhook sync — enterprise checkout pending for organization:',
          organizationId
        );
        return;
      }
    }

    // Enterprise limits are negotiated per-org and set directly on the Subscription
    // row by an admin (see setEnterpriseSubscription) — they are never derived from
    // the shared Chargebee catalog, so skip the catalog-driven overwrite here and
    // leave viewsLimit/submissionsLimit/aiCreditsLimit untouched on every webhook event.
    const isEnterprise = planId === 'enterprise';
    // No hardcoded fallback: if Chargebee can't supply the plan's entitlements we abort
    // the sync (the error is rethrown so the webhook is retried) instead of writing
    // guessed limits. Add-on quantities on the subscription are added on top.
    const limits = isEnterprise
      ? null
      : await applyAddonsToLimits(
          await getPlanLimits(planId),
          subscriptionData.subscription_items
        );

    // Defense-in-depth against the enterprise checkout quantity risk (see
    // lockEnterpriseItemPriceQuantity): if a payer still managed to change
    // quantity away from 1 — e.g. the Chargebee dashboard toggle for the
    // metadata-based lock isn't enabled — the resulting charge no longer
    // matches the negotiated price. We can't undo a completed charge from
    // here, but we must not let it pass silently.
    if (isEnterprise && firstItem?.quantity != null && Number(firstItem.quantity) !== 1) {
      logger.error(
        `[Chargebee Service] Enterprise subscription item quantity is ${firstItem.quantity} (expected 1) for organization ${organizationId} — charge may not match the negotiated price. Investigate in Chargebee.`
      );
      Sentry.captureMessage('Enterprise subscription quantity mismatch', {
        level: 'error',
        extra: { organizationId, quantity: firstItem.quantity, subscriptionId: subscriptionData.id },
      });
    }

    // Map Chargebee status to our status. `non_renewing` (cancellation scheduled
    // for term end) stays active: the customer has paid through the term and the
    // real `cancelled` event follows when it ends.
    let status = 'active';
    if (options.forceStatus) status = options.forceStatus;
    else if (subscriptionData.status === 'cancelled') status = 'cancelled';
    else if (subscriptionData.status === 'paused') status = 'expired';

    // A subscription in dunning is still `active` in Chargebee, so a generic sync
    // must not lift a local `past_due` block. It clears only on proof of payment:
    // payment_succeeded, no outstanding invoices, or a pending enterprise checkout
    // completing.
    if (status === 'active' && existing?.status === 'past_due') {
      const paymentRecovered =
        options.clearPastDue === true ||
        Number(subscriptionData.due_invoices_count) === 0 ||
        (isEnterprise && existing.enterprisePendingActivation === true);
      if (!paymentRecovered) status = 'past_due';
    }

    // Update or create subscription
    try {
      await subscriptionRepository.upsertForOrganization(
        organizationId,
        {
          chargebeeSubscriptionId: subscriptionData.id,
          planId,
          status,
          ...(limits
            ? {
                viewsLimit: limits.views,
                submissionsLimit: limits.submissions,
                emailsLimit: limits.emails,
                aiCreditsLimit: limits.aiCredits,
              }
            : {}),
          // Reaching this point with isEnterprise true means Chargebee itself now
          // reports the enterprise item on this subscription — i.e. checkout (or
          // an admin's $0 activation) has genuinely gone through, so any pending
          // "awaiting payment" flag is resolved. Non-enterprise plans never set
          // this — it stays whatever it was (irrelevant for those planIds).
          ...(isEnterprise ? { enterprisePendingActivation: false } : {}),
          ...(options.occurredAt ? { lastWebhookEventAt: options.occurredAt } : {}),
          currentPeriodStart: new Date(
            subscriptionData.current_term_start * 1000
          ),
          currentPeriodEnd: new Date(subscriptionData.current_term_end * 1000),
        },
        {
          id: `sub_${organizationId}`,
          organizationId,
          chargebeeCustomerId: customerId,
          chargebeeSubscriptionId: subscriptionData.id,
          planId,
          status,
          viewsUsed: 0,
          submissionsUsed: 0,
          emailsUsed: 0,
          // No existing row to preserve limits from (shouldn't normally happen for an
          // enterprise org, since every org already has a subscription from signup) —
          // default to unlimited rather than guessing at a catalog value.
          viewsLimit: limits ? limits.views : null,
          submissionsLimit: limits ? limits.submissions : null,
          emailsLimit: limits ? limits.emails : null,
          aiCreditsLimit: limits ? limits.aiCredits : null,
          ...(isEnterprise ? { enterprisePendingActivation: false } : {}),
          ...(options.occurredAt ? { lastWebhookEventAt: options.occurredAt } : {}),
          currentPeriodStart: new Date(
            subscriptionData.current_term_start * 1000
          ),
          currentPeriodEnd: new Date(subscriptionData.current_term_end * 1000),
        }
      );
    } catch (error: any) {
      // The organization was deleted while this event was in flight (foreign key gone).
      if (error?.code === 'P2003') {
        logger.warn('[Chargebee Service] Ignoring subscription event for a deleted organization', { organizationId });
        return;
      }
      throw error;
    }

    logger.info('[Chargebee Service] Synced subscription for organization:', organizationId);
    const result: SubscriptionSyncResult = {
      organizationId,
      previousPlanId: existing?.planId ?? null,
      previousStatus: existing?.status ?? null,
      planId,
      status,
    };

    // A free org that checked out in another currency got a new subscription
    // (Chargebee can't change a subscription's currency). Once it takes over,
    // cancel the old free one so it stops renewing. Best effort: its leftover
    // events are already ignored as foreign.
    const previousSubscriptionId = existing?.chargebeeSubscriptionId;
    if (
      previousSubscriptionId &&
      previousSubscriptionId !== subscriptionData.id &&
      existing?.planId === 'free' &&
      status === 'active'
    ) {
      try {
        // `existing` was read before the awaits above; an admin may have moved
        // the old subscription to a paid plan meanwhile. Re-read it and cancel
        // only if it is still on the free plan.
        const previousItems = await fetchSubscriptionItems(previousSubscriptionId);
        const previousPlan = previousItems.find((item) => item?.item_type === 'plan');
        if (String(previousPlan?.item_id ?? '').toLowerCase() !== 'free') {
          logger.warn('[Chargebee Service] Replaced subscription is no longer free; not cancelling it', {
            organizationId,
            previousSubscriptionId,
          });
          return result;
        }
        await cancelSubscriptionImmediately(previousSubscriptionId);
      } catch (cancelError) {
        logger.error('[Chargebee Service] Could not cancel the replaced free subscription', {
          organizationId,
          previousSubscriptionId,
          cancelError,
        });
      }
    }
    return result;
  } catch (error: any) {
    logger.error('[Chargebee Service] Error syncing subscription:', error);
    throw error;
  }
};

/**
 * Fallback sync for the post-checkout redirect landing page.
 *
 * Chargebee's hosted-page checkout redirects the browser back to
 * `redirect_url` with `?id=<hostedPageId>&state=<state>` query params.
 * Per Chargebee's documented pattern, the receiving page should retrieve
 * that hosted page server-side to get an immediate, synchronous read of the
 * checkout outcome — the webhook that would otherwise drive the sync is
 * asynchronous and, in local development, frequently can't reach the
 * backend at all (Chargebee can't deliver test-site webhooks to
 * localhost). This applies the exact same sync path a webhook would
 * (`syncSubscriptionFromWebhook`), so it stays idempotent with — not a
 * duplicate of — normal webhook-driven sync.
 *
 * Verifies the hosted page's customer belongs to the calling organization
 * before syncing anything, so one org can't force a sync using another
 * org's (guessable, sequential-looking) hosted page id.
 */
export const syncFromHostedPage = async (
  hostedPageId: string,
  organizationId: string
): Promise<{ synced: boolean; state?: string }> => {
  const result: any = await chargebee.hostedPage.retrieve(hostedPageId);
  const hostedPage = result.hosted_page;
  const state = hostedPage?.state;

  if (state !== 'succeeded') {
    // 'created'/'requested' — payment still in flight, let the caller keep
    // polling. 'cancelled'/'acknowledged' — nothing new to sync.
    logger.info('[Chargebee Service] Hosted page not in succeeded state — skipping sync', {
      hostedPageId,
      organizationId,
      state,
    });
    return { synced: false, state };
  }

  const subscriptionData = hostedPage.content?.subscription;
  if (!subscriptionData) {
    logger.warn('[Chargebee Service] Hosted page succeeded but has no subscription content', {
      hostedPageId,
      organizationId,
    });
    return { synced: false, state };
  }

  const expectedCustomerId = `org_${organizationId}`;
  if (subscriptionData.customer_id !== expectedCustomerId) {
    logger.warn(
      '[Chargebee Service] Hosted page customer does not match requesting organization — refusing to sync',
      { hostedPageId, organizationId }
    );
    return { synced: false, state };
  }

  // The hosted page only carries a snapshot taken at checkout time. Replaying
  // it could restore a plan that was since cancelled or downgraded, so always
  // sync the live subscription instead.
  const liveResult: any = await chargebee.subscription.retrieve(subscriptionData.id);
  const liveSubscription = liveResult.subscription;
  if (!liveSubscription || liveSubscription.customer_id !== expectedCustomerId) {
    logger.warn(
      '[Chargebee Service] Live subscription does not belong to requesting organization — refusing to sync',
      { hostedPageId, organizationId }
    );
    return { synced: false, state };
  }

  const sync = await syncSubscriptionFromWebhook(liveSubscription, { allowTakeover: true });
  // The checkout redirect can apply a plan change before its webhook arrives; whichever lands
  // first sees the change, so each change is reported once. If the live subscription has already
  // ended, describe it as a cancellation: the later cancellation webhook sees `cancelled` already
  // stored and would not report it.
  const redirectEventType = sync?.status === 'cancelled' ? 'subscription_cancelled' : 'subscription_changed';
  for (const described of describeChargebeeEvent(
    { event_type: redirectEventType, content: { subscription: liveSubscription } },
    sync
  )) {
    trackServerEvent(described.name, {
      properties: { ...described.properties, chargebee_event: 'checkout_redirect_sync' },
    });
  }
  logger.info('[Chargebee Service] Synced subscription from hosted page', {
    hostedPageId,
    organizationId,
    subscriptionId: liveSubscription.id,
    subscriptionStatus: liveSubscription.status,
  });

  // Mark the page consumed so the same id cannot be replayed later.
  try {
    await chargebee.hostedPage.acknowledge(hostedPageId);
  } catch (error: unknown) {
    logger.warn('[Chargebee Service] Could not acknowledge hosted page', { hostedPageId, error });
  }
  return { synced: true, state };
};

/**
 * Handle subscription renewal from webhook
 * Resets views/submissions usage counters for the new billing period.
 *
 * AI credit usage does NOT need an explicit reset here: `aiUsageService`'s
 * `currentPeriod()` reads `Subscription.currentPeriodStart`/`currentPeriodEnd`
 * directly, and `resetUsageCounters` below just updated those to the new
 * period, so the next `recordAITokenUsage` call upserts an `AIUsage` row
 * keyed to the new `periodStart` — starting that period's usage at zero.
 */
export const handleSubscriptionRenewal = async (
  subscriptionData: any,
  options: Pick<SubscriptionSyncOptions, 'occurredAt'> = {}
): Promise<void> => {
  try {
    const customerId = subscriptionData.customer_id;
    if (typeof customerId !== 'string' || !customerId) return;
    const organizationId = customerId.replace('org_', '');

    const existing = await subscriptionRepository.findUnique({ where: { organizationId } });
    // No row yet: the accompanying sync creates it with zeroed counters.
    if (!existing || isStaleWebhookEvent(existing, options.occurredAt)) return;
    if (isForeignSubscriptionEvent(existing, subscriptionData)) {
      logger.warn(
        '[Chargebee Service] Ignoring renewal for a subscription that is not the organization\'s current one',
        { organizationId, eventSubscriptionId: subscriptionData.id }
      );
      return;
    }

    const periodStart = new Date(subscriptionData.current_term_start * 1000);
    const periodEnd = new Date(subscriptionData.current_term_end * 1000);

    // A duplicate or delayed renewal must not zero mid-period usage: only a term
    // that actually advanced past the stored one is a new billing period. Must run
    // before the sync that rewrites currentPeriodStart.
    if (periodStart <= existing.currentPeriodStart) {
      logger.info('[Chargebee Service] Renewal does not advance the billing period — usage kept', {
        organizationId,
      });
      return;
    }

    await resetUsageCounters(organizationId, periodStart, periodEnd);
    invalidateAIBudgetCache(organizationId);

    logger.info('[Chargebee Service] Reset usage counters for organization:', organizationId);
  } catch (error: any) {
    logger.error('[Chargebee Service] Error handling subscription renewal:', error);
    throw error;
  }
};

/**
 * Handle customer_deleted: the Chargebee customer is gone, so the org can no longer
 * hold a paid plan — mark the row cancelled (free-limit floor applies).
 */
export const handleCustomerDeleted = async (
  event: any,
  options: Pick<SubscriptionSyncOptions, 'occurredAt'> = {}
): Promise<void> => {
  const customerId = event.content?.customer?.id;
  if (typeof customerId !== 'string' || !customerId) return;
  const organizationId = customerId.replace('org_', '');

  const existing = await subscriptionRepository.findUnique({ where: { organizationId } });
  if (!existing || isStaleWebhookEvent(existing, options.occurredAt)) return;

  await subscriptionRepository.update({
    where: { organizationId },
    data: {
      status: 'cancelled',
      ...(options.occurredAt ? { lastWebhookEventAt: options.occurredAt } : {}),
    },
  });
  logger.warn('[Chargebee Service] Customer deleted — subscription marked cancelled for org:', organizationId);
};

/**
 * Handle a payment_failed Chargebee webhook event.
 * Marks the subscription as past_due and emails the org owner.
 */
export const handlePaymentFailed = async (
  event: any,
  options: Pick<SubscriptionSyncOptions, 'occurredAt'> = {}
): Promise<void> => {
  const subscription = event.content?.subscription;
  if (!subscription) return;

  const customerId = String(subscription.customer_id ?? '');
  const organizationId = customerId.replace('org_', '');
  if (!organizationId) return;

  try {
    const existing = await subscriptionRepository.findUnique({ where: { organizationId } });
    if (isStaleWebhookEvent(existing, options.occurredAt)) {
      logger.warn('[Chargebee Service] Ignoring stale payment failure', { organizationId });
      return;
    }
    if (isForeignSubscriptionEvent(existing, subscription)) {
      logger.warn(
        '[Chargebee Service] Ignoring payment failure for a subscription that is not the organization\'s current one',
        { organizationId, eventSubscriptionId: subscription.id }
      );
      return;
    }

    await subscriptionRepository.update({
      where: { organizationId },
      data: {
        status: 'past_due',
        ...(options.occurredAt ? { lastWebhookEventAt: options.occurredAt } : {}),
      },
    });

    const org = await organizationRepository.findUnique({
      where: { id: organizationId },
      include: {
        members: {
          where: { role: 'owner' },
          include: { user: { select: { email: true, name: true } } },
          take: 1,
        },
      },
    });

    const owner = org?.members[0]?.user;
    if (owner?.email) {
      const portalUrl = process.env.BETTER_AUTH_URL?.replace(':4000', ':3000') || 'https://app.dculus.com';
      await sendEmail({
        to: owner.email,
        subject: 'Action required: payment failed for your Dculus Forms subscription',
        html: `<p>Hi ${owner.name || 'there'},</p>
<p>We were unable to process the latest payment for your <strong>${org?.name}</strong> subscription on Dculus Forms.</p>
<p>Please update your payment details as soon as possible to avoid service interruption. Your subscription will be cancelled after the dunning period if payment is not recovered.</p>
<p><a href="${portalUrl}/pricing">Update payment details →</a></p>
<p>If you believe this is an error, please contact support.</p>`,
        text: `Hi ${owner.name || 'there'},\n\nWe were unable to process payment for your ${org?.name} subscription on Dculus Forms. Please update your payment details at ${portalUrl}/pricing to avoid service interruption.\n\nIf you believe this is an error, please contact support.`,
        analytics: { kind: 'other', organizationId },
      });
    }

    logger.warn('[Chargebee Service] Payment failed — subscription marked past_due for org:', organizationId);
  } catch (error: any) {
    Sentry.captureException(error);
    logger.error('[Chargebee Service] Error handling payment failure:', error);
    throw error;
  }
};

/**
 * Cache for plans to avoid hitting Chargebee API on every request
 * Cache expires after 5 minutes
 */
let plansCache: any[] | null = null;
let plansCacheTime: number = 0;
const CACHE_DURATION = 5 * 60 * 1000; // 5 minutes

/**
 * Drop the cached public plan list. Must be called after any catalog mutation
 * (create/update/archive plan) so the pricing page reflects changes immediately
 * instead of after the 5-minute TTL.
 */
export const invalidatePlansCache = (): void => {
  plansCache = null;
  plansCacheTime = 0;
};

/**
 * Get available plans with pricing from Chargebee
 * Fetches all item prices with their associated items and entitlements
 * Results are cached for 5 minutes to improve performance
 */
export const getAvailablePlans = async () => {
  // Check cache first
  const now = Date.now();
  if (plansCache && (now - plansCacheTime) < CACHE_DURATION) {
    logger.info('[Chargebee Service] Returning cached plans');
    return plansCache;
  }

  try {
    // Fetch all item prices from Chargebee
    let offset: string | undefined = undefined;
    let allItemPrices: any[] = [];

    do {
      const params: any = { limit: 100 };
      if (offset) params.offset = offset;

      const result: any = await chargebee.itemPrice.list(params);
      allItemPrices = allItemPrices.concat(result.list);
      offset = result.next_offset;
    } while (offset);

    // Fetch entitlements (features) for all item prices
    offset = undefined;
    let allEntitlements: any[] = [];

    do {
      const params: any = { limit: 100 };
      if (offset) params.offset = offset;

      const result: any = await chargebee.entitlement.list(params);
      allEntitlements = allEntitlements.concat(result.list);
      offset = result.next_offset;
    } while (offset);

    // Group entitlements by item price ID
    const entitlementsByItemPrice: Record<string, Record<string, any>> = {};
    for (const entry of allEntitlements) {
      const ent = entry.entitlement;
      if (!entitlementsByItemPrice[ent.entity_id]) {
        entitlementsByItemPrice[ent.entity_id] = {};
      }
      // Map feature_id to value (e.g., "form_views" -> 10000)
      entitlementsByItemPrice[ent.entity_id][ent.feature_id] = ent.value;
    }

    // Fetch item details and group prices by item (plan)
    const itemDetailsCache: Record<string, any> = {};
    const plansByItem: Record<string, any> = {};

    for (const entry of allItemPrices) {
      const itemPrice = entry.item_price;

      // Skip non-plan items (addons, charges)
      if (itemPrice.item_type !== 'plan') continue;

      // Enterprise is admin-assisted only (negotiated per-org, no self-serve checkout) —
      // never surface it on the public availablePlans list / Pricing page.
      if ((itemPrice.item_id ?? '').toLowerCase() === 'enterprise') continue;

      // Archived prices keep renewing existing subscriptions but can't be purchased.
      if (itemPrice.status === 'archived') continue;

      // Fetch item details if not cached
      if (!itemDetailsCache[itemPrice.item_id]) {
        const itemResult: any = await chargebee.item.retrieve(itemPrice.item_id);
        itemDetailsCache[itemPrice.item_id] = itemResult.item;
      }

      const item = itemDetailsCache[itemPrice.item_id];

      // Plans hidden from the pricing page (admin "Visible on pricing page" toggle
      // → enabled_for_checkout) and retired plans never appear on the public list.
      if (item.enabled_for_checkout === false || item.status === 'archived') continue;
      // Use external_name as plan ID, or normalize the item name to lowercase without spaces
      let planId = item.external_name || item.name || item.id;
      // Normalize to lowercase and remove spaces for consistency
      planId = planId.toLowerCase().replace(/\s+/g, '-').replace(/-plan$/, '');

      // Initialize plan if not exists
      if (!plansByItem[planId]) {
        plansByItem[planId] = {
          id: planId,
          name: item.name,
          description: item.description || '',
          prices: [],
          features: {},
        };
      }

      // Add price to plan
      // Convert from smallest unit (cents/paise) to actual currency (dollars/rupees)
      const amountInCurrency = (itemPrice.price || 0) / 100;

      plansByItem[planId].prices.push({
        id: itemPrice.id,
        currency: itemPrice.currency_code,
        amount: amountInCurrency, // Converted to dollars/rupees
        period: itemPrice.period_unit, // 'month' or 'year'
      });

      // Add features/entitlements if available
      if (entitlementsByItemPrice[itemPrice.id]) {
        const features = entitlementsByItemPrice[itemPrice.id];

        // Map Chargebee feature IDs to our format
        plansByItem[planId].features = {
          views: entitlementToLimit(features['form_views']),
          submissions: entitlementToLimit(features['form_submissions']),
          emails: entitlementToLimit(features['emails_sent']),
          aiCredits: entitlementToLimit(features['ai_credits']),
        };
      }
    }

    // Convert to array and sort by a logical order (free, starter, advanced)
    const plans = Object.values(plansByItem);

    // Sort plans: free first, then by price
    plans.sort((a: any, b: any) => {
      // Free plan always first
      if (a.id === 'free') return -1;
      if (b.id === 'free') return 1;

      // Sort by lowest price
      const aPrice = Math.min(...a.prices.map((p: any) => p.amount));
      const bPrice = Math.min(...b.prices.map((p: any) => p.amount));
      return aPrice - bPrice;
    });

    logger.info('[Chargebee Service] Fetched plans from Chargebee:', plans.length);

    // Update cache
    plansCache = plans;
    plansCacheTime = Date.now();

    return plans;
  } catch (error: any) {
    logger.error('[Chargebee Service] Error fetching plans from Chargebee:', error);

    // No hardcoded catalog: serve the last good (stale) copy if we have one,
    // otherwise surface the failure to the caller.
    if (plansCache) {
      logger.warn('[Chargebee Service] Serving stale plans cache after Chargebee error');
      return plansCache;
    }
    throw error;
  }
};

// ---------------------------------------------------------------------------
// Plan catalog management — admin-app driven CRUD over Chargebee items/prices.
//
// A "plan" is a Chargebee item (type: plan) plus one item price per
// currency×period combination (id convention: {planId}-{currency}-{period})
// plus feature entitlements attached at item-price level (entity_type:
// plan_price). Limits use null = unlimited (entitlement value "Unlimited").
// ---------------------------------------------------------------------------

export interface PlanLimitsInput {
  views: number | null;
  submissions: number | null;
  emails: number | null;
  aiCredits: number | null;
}

export interface PlanPriceInput {
  currency: 'USD' | 'INR';
  period: 'monthly' | 'yearly';
  priceInSmallestUnit: number;
}

export interface AdminPlanCatalogEntry {
  id: string;
  name: string;
  description: string;
  status: 'active' | 'archived';
  visibleOnPricingPage: boolean;
  prices: {
    id: string;
    currency: string;
    period: 'monthly' | 'yearly';
    priceInSmallestUnit: number;
    status: 'active' | 'archived';
  }[];
  limits: PlanLimitsInput;
}

const PLAN_FEATURE_IDS = {
  views: 'form_views',
  submissions: 'form_submissions',
  emails: 'emails_sent',
  aiCredits: 'ai_credits',
} as const;

// Plan ids become Chargebee item ids and item-price id prefixes; keep them
// URL/id-safe and unambiguous when parsing {planId}-{currency}-{period}.
const PLAN_ID_REGEX = /^[a-z0-9][a-z0-9-]{1,48}$/;

const planItemPriceId = (planId: string, currency: string, period: string): string =>
  `${planId}-${currency.toLowerCase()}-${period}`;

const limitToEntitlementValue = (v: number | null): string =>
  v == null ? 'Unlimited' : String(v);

let cachedItemFamilyId: string | null = null;

const resolveItemFamilyId = async (): Promise<string> => {
  if (process.env.CHARGEBEE_ITEM_FAMILY_ID) return process.env.CHARGEBEE_ITEM_FAMILY_ID;
  if (cachedItemFamilyId) return cachedItemFamilyId;
  const result: any = await chargebee.item.retrieve('free');
  if (!result.item?.item_family_id) {
    throw new Error('Could not resolve Chargebee item family id from the free plan');
  }
  cachedItemFamilyId = result.item.item_family_id;
  return cachedItemFamilyId!;
};

const upsertPlanEntitlements = async (
  itemPriceIds: string[],
  limits: PlanLimitsInput
): Promise<void> => {
  if (itemPriceIds.length === 0) return;
  const entitlements = itemPriceIds.flatMap((priceId) => [
    {
      entity_id: priceId,
      entity_type: 'plan_price',
      feature_id: PLAN_FEATURE_IDS.views,
      value: limitToEntitlementValue(limits.views),
    },
    {
      entity_id: priceId,
      entity_type: 'plan_price',
      feature_id: PLAN_FEATURE_IDS.submissions,
      value: limitToEntitlementValue(limits.submissions),
    },
    {
      entity_id: priceId,
      entity_type: 'plan_price',
      feature_id: PLAN_FEATURE_IDS.emails,
      value: limitToEntitlementValue(limits.emails),
    },
    {
      entity_id: priceId,
      entity_type: 'plan_price',
      feature_id: PLAN_FEATURE_IDS.aiCredits,
      value: limitToEntitlementValue(limits.aiCredits),
    },
  ]);
  await chargebee.entitlement.create({ action: 'upsert', entitlements } as any);
};

/**
 * Full plan catalog for the admin app — unlike getAvailablePlans this includes
 * hidden, archived, and enterprise plans, is never cached (mutation → refetch
 * flows must be consistent), and reports prices in the smallest currency unit.
 */
export const getAdminPlanCatalog = async (): Promise<AdminPlanCatalogEntry[]> => {
  let offset: string | undefined = undefined;
  const items: any[] = [];
  do {
    const params: any = { limit: 100, type: { is: 'plan' }, status: { in: ['active', 'archived'] } };
    if (offset) params.offset = offset;
    const result: any = await chargebee.item.list(params);
    items.push(...result.list.map((entry: any) => entry.item));
    offset = result.next_offset;
  } while (offset);

  offset = undefined;
  const itemPrices: any[] = [];
  do {
    const params: any = { limit: 100 };
    if (offset) params.offset = offset;
    const result: any = await chargebee.itemPrice.list(params);
    itemPrices.push(...result.list.map((entry: any) => entry.item_price));
    offset = result.next_offset;
  } while (offset);

  offset = undefined;
  const entitlements: any[] = [];
  do {
    const params: any = { limit: 100 };
    if (offset) params.offset = offset;
    const result: any = await chargebee.entitlement.list(params);
    entitlements.push(...result.list.map((entry: any) => entry.entitlement));
    offset = result.next_offset;
  } while (offset);

  const entitlementsByPriceId: Record<string, Record<string, any>> = {};
  for (const ent of entitlements) {
    (entitlementsByPriceId[ent.entity_id] ??= {})[ent.feature_id] = ent.value;
  }

  return items.map((item) => {
    const prices = itemPrices
      .filter((p) => p.item_id === item.id && p.status !== 'deleted')
      .map((p) => ({
        id: p.id,
        currency: String(p.currency_code ?? '').toUpperCase(),
        period: (p.period_unit === 'year' ? 'yearly' : 'monthly') as 'monthly' | 'yearly',
        priceInSmallestUnit: p.price ?? 0,
        status: (p.status === 'archived' ? 'archived' : 'active') as 'active' | 'archived',
      }));
    const features = prices.map((p) => entitlementsByPriceId[p.id]).find((f) => f) ?? {};
    return {
      id: item.id,
      name: item.name,
      description: item.description || '',
      status: (item.status === 'archived' ? 'archived' : 'active') as 'active' | 'archived',
      // Enterprise is admin-assisted only and never listed publicly, whatever
      // its Chargebee checkout flag says.
      visibleOnPricingPage: item.enabled_for_checkout !== false && item.id !== 'enterprise',
      prices,
      limits: {
        views: entitlementToLimit(features[PLAN_FEATURE_IDS.views]),
        submissions: entitlementToLimit(features[PLAN_FEATURE_IDS.submissions]),
        emails: entitlementToLimit(features[PLAN_FEATURE_IDS.emails]),
        aiCredits: entitlementToLimit(features[PLAN_FEATURE_IDS.aiCredits]),
      },
    };
  });
};

// Creates the item price, or updates its price when it already exists — this
// makes plan creation idempotent, so re-saving repairs a partially created plan.
const createOrUpdatePlanPrice = async (
  planId: string,
  planName: string,
  price: PlanPriceInput
): Promise<void> => {
  const priceId = planItemPriceId(planId, price.currency, price.period);
  try {
    await chargebee.itemPrice.create({
      id: priceId,
      item_id: planId,
      name: `${planName} ${price.currency} ${price.period}`,
      external_name: planName,
      currency_code: price.currency,
      price: price.priceInSmallestUnit,
      pricing_model: 'per_unit',
      period: 1,
      period_unit: price.period === 'yearly' ? 'year' : 'month',
    } as any);
  } catch (error: any) {
    const isDuplicate =
      error?.api_error_code === 'duplicate_entry' ||
      /already exists|duplicate/i.test(String(error?.message ?? ''));
    if (!isDuplicate) throw error;
    await chargebee.itemPrice.update(priceId, { price: price.priceInSmallestUnit } as any);
  }
};

export const createPlan = async (params: {
  id: string;
  name: string;
  description?: string;
  prices: PlanPriceInput[];
  limits: PlanLimitsInput;
  visibleOnPricingPage?: boolean;
}): Promise<void> => {
  const { id, name, description, prices, limits, visibleOnPricingPage = false } = params;

  if (!PLAN_ID_REGEX.test(id)) {
    throw new Error(
      'Plan id must be 2-49 characters of lowercase letters, numbers, and hyphens'
    );
  }
  if (id === 'enterprise') {
    throw new Error('The enterprise plan id is reserved for per-organization deals');
  }
  if (prices.length === 0) {
    throw new Error('A plan needs at least one price');
  }

  const itemFamilyId = await resolveItemFamilyId();

  try {
    await chargebee.item.create({
      id,
      name,
      external_name: name,
      description,
      type: 'plan',
      item_family_id: itemFamilyId,
      enabled_for_checkout: visibleOnPricingPage,
    } as any);
  } catch (error: any) {
    logger.error('[Chargebee Service] Error creating plan item:', error);
    throw new Error(`Failed to create Chargebee plan: ${error.message}`);
  }

  try {
    for (const price of prices) {
      await createOrUpdatePlanPrice(id, name, price);
    }
    await upsertPlanEntitlements(
      prices.map((p) => planItemPriceId(id, p.currency, p.period)),
      limits
    );
  } catch (error: any) {
    logger.error('[Chargebee Service] Error creating plan prices/entitlements:', error);
    invalidatePlansCache();
    throw new Error(
      `Plan "${id}" was only partially created (${error.message}). Edit and save it again to finish setting it up.`
    );
  }

  invalidatePlansCache();
  logger.info('[Chargebee Service] Created plan:', id);
};

export const updatePlan = async (params: {
  id: string;
  name?: string;
  description?: string;
  prices?: PlanPriceInput[];
  limits?: PlanLimitsInput;
  visibleOnPricingPage?: boolean;
}): Promise<{ backfilledOrganizations: number }> => {
  const { id, name, description, prices, limits, visibleOnPricingPage } = params;

  if (id === 'enterprise' && visibleOnPricingPage === true) {
    throw new Error('The enterprise plan can never be visible on the pricing page');
  }

  const entry = (await getAdminPlanCatalog()).find((p) => p.id === id);
  if (!entry) {
    throw new Error(`Plan "${id}" does not exist in the Chargebee catalog`);
  }

  try {
    const itemUpdate: any = {};
    if (name !== undefined) {
      itemUpdate.name = name;
      itemUpdate.external_name = name;
    }
    if (description !== undefined) itemUpdate.description = description;
    if (visibleOnPricingPage !== undefined) itemUpdate.enabled_for_checkout = visibleOnPricingPage;
    if (Object.keys(itemUpdate).length > 0) {
      await chargebee.item.update(id, itemUpdate);
    }

    const newPriceIds: string[] = [];
    if (prices?.length) {
      const existingIds = new Set(entry.prices.map((p) => p.id));
      const planName = name ?? entry.name;
      for (const price of prices) {
        const priceId = planItemPriceId(id, price.currency, price.period);
        if (existingIds.has(priceId)) {
          // Only the amount is mutable — Chargebee locks currency/period/pricing
          // model once subscriptions or invoices exist on an item price.
          await chargebee.itemPrice.update(priceId, { price: price.priceInSmallestUnit } as any);
        } else {
          await createOrUpdatePlanPrice(id, planName, price);
          newPriceIds.push(priceId);
        }
      }
    }

    if (limits) {
      const activePriceIds = entry.prices.filter((p) => p.status === 'active').map((p) => p.id);
      await upsertPlanEntitlements([...new Set([...activePriceIds, ...newPriceIds])], limits);
    } else if (newPriceIds.length > 0) {
      // New prices still need the plan's current limits attached.
      await upsertPlanEntitlements(newPriceIds, entry.limits);
    }
  } catch (error: any) {
    logger.error('[Chargebee Service] Error updating plan:', error);
    invalidatePlansCache();
    throw new Error(`Failed to update Chargebee plan: ${error.message}`);
  }

  invalidatePlansCache();

  let backfilledOrganizations = 0;
  if (limits && id !== 'enterprise') {
    backfilledOrganizations = await applyPlanLimitsToOrganizations(id, limits);
  }

  logger.info('[Chargebee Service] Updated plan:', id);
  return { backfilledOrganizations };
};

export const archivePlan = async (planId: string): Promise<void> => {
  if (planId === 'free' || planId === 'enterprise') {
    throw new Error(`The ${planId} plan cannot be archived`);
  }

  try {
    await chargebee.item.update(planId, { status: 'archived', enabled_for_checkout: false } as any);
    const result: any = await chargebee.itemPrice.list({ item_id: { is: planId }, limit: 100 } as any);
    for (const entry of result.list) {
      if (entry.item_price.status === 'active') {
        await chargebee.itemPrice.update(entry.item_price.id, { status: 'archived' } as any);
      }
    }
  } catch (error: any) {
    logger.error('[Chargebee Service] Error archiving plan:', error);
    invalidatePlansCache();
    throw new Error(`Failed to archive plan: ${error.message}`);
  }

  invalidatePlansCache();
  logger.info('[Chargebee Service] Archived plan:', planId);
};

export const unarchivePlan = async (planId: string): Promise<void> => {
  try {
    await chargebee.item.update(planId, { status: 'active' } as any);
    const result: any = await chargebee.itemPrice.list({ item_id: { is: planId }, limit: 100 } as any);
    for (const entry of result.list) {
      if (entry.item_price.status === 'archived') {
        await chargebee.itemPrice.update(entry.item_price.id, { status: 'active' } as any);
      }
    }
  } catch (error: any) {
    logger.error('[Chargebee Service] Error unarchiving plan:', error);
    invalidatePlansCache();
    throw new Error(`Failed to restore plan: ${error.message}`);
  }

  invalidatePlansCache();
  logger.info('[Chargebee Service] Restored plan:', planId);
};

// ---------------------------------------------------------------------------
// Add-on catalog — admin-app driven CRUD over Chargebee add-on items.
//
// An add-on is a Chargebee item (type: addon) plus item prices, with feature
// entitlements attached at addon_price level. Each entitlement is the PER-UNIT
// grant; the subscription item's quantity multiplies it (see applyAddonsToLimits).
// A null grant means the add-on does not touch that meter.
// ---------------------------------------------------------------------------

export type AddonGrantsInput = PlanLimitsInput;

export interface AdminAddonCatalogEntry {
  id: string;
  name: string;
  description: string;
  status: 'active' | 'archived';
  prices: AdminPlanCatalogEntry['prices'];
  grants: AddonGrantsInput;
}

const listAllPages = async (fetchPage: (offset?: string) => Promise<any>): Promise<any[]> => {
  const rows: any[] = [];
  let offset: string | undefined;
  do {
    const result = await fetchPage(offset);
    rows.push(...result.list);
    offset = result.next_offset;
  } while (offset);
  return rows;
};

export const getAdminAddonCatalog = async (): Promise<AdminAddonCatalogEntry[]> => {
  const items = (
    await listAllPages((offset) =>
      chargebee.item.list({
        limit: 100,
        type: { is: 'addon' },
        status: { in: ['active', 'archived'] },
        ...(offset ? { offset } : {}),
      } as any)
    )
  )
    .map((entry) => entry.item)
    .filter((item) => item.type === 'addon');
  if (items.length === 0) return [];

  const itemPrices = (
    await listAllPages((offset) =>
      chargebee.itemPrice.list({ limit: 100, ...(offset ? { offset } : {}) } as any)
    )
  ).map((entry) => entry.item_price);
  const entitlements = (
    await listAllPages((offset) =>
      chargebee.entitlement.list({ limit: 100, ...(offset ? { offset } : {}) } as any)
    )
  ).map((entry) => entry.entitlement);

  const byPriceId: Record<string, Record<string, any>> = {};
  for (const ent of entitlements) {
    (byPriceId[ent.entity_id] ??= {})[ent.feature_id] = ent.value;
  }

  return items.map((item) => {
    const prices = itemPrices
      .filter((p) => p.item_id === item.id && p.status !== 'deleted')
      .map((p) => ({
        id: p.id,
        currency: String(p.currency_code ?? '').toUpperCase(),
        period: (p.period_unit === 'year' ? 'yearly' : 'monthly') as 'monthly' | 'yearly',
        priceInSmallestUnit: p.price ?? 0,
        status: (p.status === 'archived' ? 'archived' : 'active') as 'active' | 'archived',
      }));
    const features = prices.map((p) => byPriceId[p.id]).find((f) => f) ?? {};
    return {
      id: item.id,
      name: item.name,
      description: item.description || '',
      status: (item.status === 'archived' ? 'archived' : 'active') as 'active' | 'archived',
      prices,
      grants: {
        views: entitlementToLimit(features[PLAN_FEATURE_IDS.views]),
        submissions: entitlementToLimit(features[PLAN_FEATURE_IDS.submissions]),
        emails: entitlementToLimit(features[PLAN_FEATURE_IDS.emails]),
        aiCredits: entitlementToLimit(features[PLAN_FEATURE_IDS.aiCredits]),
      },
    };
  });
};

const GRANT_KEYS: [keyof AddonGrantsInput, string][] = [
  ['views', PLAN_FEATURE_IDS.views],
  ['submissions', PLAN_FEATURE_IDS.submissions],
  ['emails', PLAN_FEATURE_IDS.emails],
  ['aiCredits', PLAN_FEATURE_IDS.aiCredits],
];

/** Upsert granted meters; remove entitlements for meters whose grant is now null. */
const syncAddonEntitlements = async (
  itemPriceIds: string[],
  grants: AddonGrantsInput
): Promise<void> => {
  if (itemPriceIds.length === 0) return;
  const rowFor = (priceId: string, featureId: string, value?: string) => ({
    entity_id: priceId,
    entity_type: 'addon_price',
    feature_id: featureId,
    ...(value !== undefined ? { value } : {}),
  });
  const upserts = itemPriceIds.flatMap((priceId) =>
    GRANT_KEYS.filter(([key]) => grants[key] != null).map(([key, featureId]) =>
      rowFor(priceId, featureId, String(grants[key]))
    )
  );
  const removals = itemPriceIds.flatMap((priceId) =>
    GRANT_KEYS.filter(([key]) => grants[key] == null).map(([, featureId]) => rowFor(priceId, featureId))
  );
  if (upserts.length > 0) {
    await chargebee.entitlement.create({ action: 'upsert', entitlements: upserts } as any);
  }
  for (const removal of removals) {
    try {
      await chargebee.entitlement.create({ action: 'remove', entitlements: [removal] } as any);
    } catch (error: any) {
      // Nothing to remove (entitlement never existed) is fine.
      if (error?.api_error_code !== 'resource_not_found') throw error;
    }
  }
};

const assertValidGrants = (grants: AddonGrantsInput): void => {
  if (GRANT_KEYS.every(([key]) => grants[key] == null)) {
    throw new Error('An add-on must grant at least one meter');
  }
};

export const createAddon = async (params: {
  id: string;
  name: string;
  description?: string;
  prices: PlanPriceInput[];
  grants: AddonGrantsInput;
}): Promise<void> => {
  const { id, name, description, prices, grants } = params;

  if (!PLAN_ID_REGEX.test(id)) {
    throw new Error('Add-on id must be 2-49 characters of lowercase letters, numbers, and hyphens');
  }
  if (id === 'free' || id === 'enterprise') {
    throw new Error(`The id "${id}" is reserved for a plan`);
  }
  if (prices.length === 0) {
    throw new Error('An add-on needs at least one price');
  }
  assertValidGrants(grants);

  try {
    await chargebee.item.create({
      id,
      name,
      external_name: name,
      description,
      type: 'addon',
      item_family_id: await resolveItemFamilyId(),
      enabled_for_checkout: true,
    } as any);
  } catch (error: any) {
    logger.error('[Chargebee Service] Error creating add-on item:', error);
    throw new Error(`Failed to create Chargebee add-on: ${error.message}`);
  }

  try {
    for (const price of prices) {
      await createOrUpdatePlanPrice(id, name, price);
    }
    await syncAddonEntitlements(
      prices.map((p) => planItemPriceId(id, p.currency, p.period)),
      grants
    );
  } catch (error: any) {
    logger.error('[Chargebee Service] Error creating add-on prices/entitlements:', error);
    throw new Error(
      `Add-on "${id}" was only partially created (${error.message}). Edit and save it again to finish setting it up.`
    );
  }
  logger.info('[Chargebee Service] Created add-on:', id);
};

export const updateAddon = async (params: {
  id: string;
  name?: string;
  description?: string;
  prices?: PlanPriceInput[];
  grants?: AddonGrantsInput;
}): Promise<{ resyncedSubscriptions: number }> => {
  const { id, name, description, prices, grants } = params;

  const entry = (await getAdminAddonCatalog()).find((a) => a.id === id);
  if (!entry) {
    throw new Error(`Add-on "${id}" does not exist in the Chargebee catalog`);
  }
  if (grants) assertValidGrants(grants);

  try {
    const itemUpdate: any = {};
    if (name !== undefined) {
      itemUpdate.name = name;
      itemUpdate.external_name = name;
    }
    if (description !== undefined) itemUpdate.description = description;
    if (Object.keys(itemUpdate).length > 0) {
      await chargebee.item.update(id, itemUpdate);
    }

    const newPriceIds: string[] = [];
    if (prices?.length) {
      const existingIds = new Set(entry.prices.map((p) => p.id));
      for (const price of prices) {
        const priceId = planItemPriceId(id, price.currency, price.period);
        if (existingIds.has(priceId)) {
          await chargebee.itemPrice.update(priceId, { price: price.priceInSmallestUnit } as any);
        } else {
          await createOrUpdatePlanPrice(id, name ?? entry.name, price);
          newPriceIds.push(priceId);
        }
      }
    }

    if (grants) {
      const activePriceIds = entry.prices.filter((p) => p.status === 'active').map((p) => p.id);
      await syncAddonEntitlements([...new Set([...activePriceIds, ...newPriceIds])], grants);
    } else if (newPriceIds.length > 0) {
      await syncAddonEntitlements(newPriceIds, entry.grants);
    }
  } catch (error: any) {
    logger.error('[Chargebee Service] Error updating add-on:', error);
    throw new Error(`Failed to update Chargebee add-on: ${error.message}`);
  }
  logger.info('[Chargebee Service] Updated add-on:', id);

  // Changed per-unit grants must reach subscribers who already hold the add-on.
  const resyncedSubscriptions = grants ? await resyncSubscriptionsForAddon(id) : 0;
  return { resyncedSubscriptions };
};

export interface AvailableAddon {
  id: string;
  name: string;
  description: string;
  prices: { id: string; currency: string; amount: number; period: 'month' | 'year' }[];
  grants: AddonGrantsInput;
}

/** Add-ons customers may buy: active items with at least one active price (major-unit amounts). */
export const getAvailableAddons = async (): Promise<AvailableAddon[]> => {
  const catalog = await getAdminAddonCatalog();
  return catalog
    .filter((addon) => addon.status === 'active')
    .map((addon) => ({
      id: addon.id,
      name: addon.name,
      description: addon.description,
      prices: addon.prices
        .filter((p) => p.status === 'active')
        .map((p) => ({
          id: p.id,
          currency: p.currency,
          amount: p.priceInSmallestUnit / 100,
          period: (p.period === 'yearly' ? 'year' : 'month') as 'month' | 'year',
        })),
      grants: addon.grants,
    }))
    .filter((addon) => addon.prices.length > 0);
};

/**
 * Recompute cached limits for every subscription that currently holds `addonId`, so an
 * admin edit to the add-on's grants takes effect immediately instead of at the next
 * webhook. Chargebee can't filter subscriptions by add-on, so subscriptions are paged
 * in bulk (their items come back inline) and matched locally.
 */
export const resyncSubscriptionsForAddon = async (addonId: string): Promise<number> => {
  const holders = (
    await listAllPages((offset) =>
      chargebee.subscription.list({
        limit: 100,
        status: { in: ['active', 'non_renewing', 'in_trial'] },
        ...(offset ? { offset } : {}),
      } as any)
    )
  )
    .map((entry) => entry.subscription)
    .filter((sub) => (sub?.subscription_items ?? []).some((i: any) => i.item_type === 'addon' && i.item_id === addonId));
  if (holders.length === 0) return 0;

  const rows = await subscriptionRepository.findMany({
    where: { chargebeeSubscriptionId: { in: holders.map((h) => h.id) }, planId: { not: 'enterprise' } },
    select: { id: true, planId: true, chargebeeSubscriptionId: true },
  } as any);

  let updated = 0;
  for (const row of rows as any[]) {
    const sub = holders.find((h) => h.id === row.chargebeeSubscriptionId);
    try {
      const limits = await applyAddonsToLimits(await getPlanLimits(row.planId), sub.subscription_items);
      await subscriptionRepository.update({
        where: { id: row.id },
        data: {
          viewsLimit: limits.views,
          submissionsLimit: limits.submissions,
          emailsLimit: limits.emails,
          aiCreditsLimit: limits.aiCredits,
        },
      });
      updated++;
    } catch (error) {
      logger.error('[Chargebee Service] Could not resync subscription for add-on', { addonId, row: row.id, error });
      Sentry.captureException(error);
    }
  }
  return updated;
};

/**
 * Push edited catalog limits to every organization currently on the plan.
 * Enterprise rows are excluded by definition (their planId is 'enterprise'
 * and their limits are admin-set per org, never catalog-derived).
 */
export const applyPlanLimitsToOrganizations = async (
  planId: string,
  limits: PlanLimitsInput
): Promise<number> => {
  if (planId === 'enterprise') {
    throw new Error('Enterprise limits are managed per organization, not via the catalog');
  }

  // Cached limits include capacity bought through add-ons. If the catalog has no
  // add-ons nothing can be stacked on top of the plan, so one bulk update is exact.
  // Otherwise each subscription is recomputed from its live Chargebee items so an
  // admin edit to the plan never silently strips purchased add-on capacity.
  const hasAddons = (await getAdminAddonCatalog()).length > 0;
  if (!hasAddons) {
    const result = await subscriptionRepository.updateManyByPlan(planId, {
      viewsLimit: limits.views,
      submissionsLimit: limits.submissions,
      emailsLimit: limits.emails,
      aiCreditsLimit: limits.aiCredits,
    });
    return result.count;
  }

  const rows = await subscriptionRepository.findManyByPlan(planId);
  let updated = 0;
  for (const row of rows) {
    try {
      let effective: PlanLimits = limits;
      if (row.chargebeeSubscriptionId) {
        const result: any = await chargebee.subscription.retrieve(row.chargebeeSubscriptionId);
        effective = await applyAddonsToLimits(limits, result.subscription?.subscription_items);
      }
      await subscriptionRepository.update({
        where: { id: row.id },
        data: {
          viewsLimit: effective.views,
          submissionsLimit: effective.submissions,
          emailsLimit: effective.emails,
          aiCreditsLimit: effective.aiCredits,
        },
      });
      updated++;
    } catch (error) {
      // Leave this row on its previous (plan + add-ons) limits rather than guessing;
      // the next Chargebee webhook for it re-syncs from the catalog.
      logger.error('[Chargebee Service] Could not re-apply plan limits for subscription', {
        subscriptionRowId: row.id,
        error,
      });
      Sentry.captureException(error);
    }
  }
  return updated;
};

/**
 * Assign a catalog plan to an organization with real billing effect: the org's
 * Chargebee subscription is switched to the target plan's item price, so
 * invoicing and renewal webhooks behave like any self-serve plan change.
 *
 * Payment handling: $0 target → auto_collection off (no invoices of
 * consequence). Paid target → auto-charge only when the customer has a payment
 * source on file; otherwise auto_collection is turned off so the change never
 * fails and invoices are generated for offline collection.
 *
 * If the Chargebee call fails, Postgres is left untouched.
 */
export const changeOrganizationPlan = async (
  organizationId: string,
  planId: string
): Promise<void> => {
  if (planId === 'enterprise') {
    throw new Error('Use the enterprise flow to assign the enterprise plan');
  }

  const subscription = await subscriptionRepository.findUnique({ where: { organizationId } });
  if (!subscription) {
    throw new Error(`No subscription found for organization ${organizationId}`);
  }

  const targetPlan = (await getAdminPlanCatalog()).find((p) => p.id === planId);
  if (!targetPlan) {
    throw new Error(`Plan "${planId}" does not exist in the Chargebee catalog`);
  }
  if (targetPlan.status !== 'active') {
    throw new Error(`Plan "${planId}" is archived and cannot be assigned`);
  }
  const activePrices = targetPlan.prices.filter((p) => p.status === 'active');
  if (activePrices.length === 0) {
    throw new Error(`Plan "${planId}" has no active prices`);
  }

  // Carry over the org's current currency/period when the target plan offers it.
  let currency = 'usd';
  let period: 'monthly' | 'yearly' = 'monthly';
  if (subscription.chargebeeSubscriptionId) {
    try {
      const current: any = await chargebee.subscription.retrieve(subscription.chargebeeSubscriptionId);
      const currentPriceId = String(
        current.subscription?.subscription_items?.[0]?.item_price_id ?? ''
      ).toLowerCase();
      const match = currentPriceId.match(/-(usd|inr)-(monthly|yearly)$/);
      if (match) {
        currency = match[1];
        period = match[2] as 'monthly' | 'yearly';
      }
    } catch {
      // fall back to usd/monthly
    }
  }

  const targetPrice =
    activePrices.find((p) => p.currency.toLowerCase() === currency && p.period === period) ??
    activePrices.find((p) => p.currency.toLowerCase() === currency && p.period === 'monthly') ??
    activePrices.find((p) => p.currency.toLowerCase() === 'usd' && p.period === 'monthly') ??
    activePrices[0];

  let autoCollection: 'on' | 'off' = 'off';
  if (targetPrice.priceInSmallestUnit > 0) {
    try {
      const result: any = await chargebee.customer.retrieve(subscription.chargebeeCustomerId);
      if (result.customer?.primary_payment_source_id || result.customer?.payment_method) {
        autoCollection = 'on';
      }
    } catch {
      // Safer to under-collect (offline invoice) than to fail the assignment.
      autoCollection = 'off';
    }
  }

  let chargebeeSubscriptionId = subscription.chargebeeSubscriptionId;
  let currentPeriodStart = subscription.currentPeriodStart;
  let currentPeriodEnd = subscription.currentPeriodEnd;

  try {
    let result: any;
    if (chargebeeSubscriptionId) {
      result = await chargebee.subscription.updateForItems(chargebeeSubscriptionId, {
        // No unit_price override — the catalog price applies, which also clears
        // any previous enterprise price override on this subscription.
        subscription_items: [{ item_price_id: targetPrice.id, quantity: 1 }],
        replace_items_list: true,
        auto_collection: autoCollection,
      } as any);
    } else {
      // Subscription row was created during a Chargebee outage — repair by
      // creating the real subscription now (mirrors createFreeSubscription).
      result = await chargebee.subscription.createWithItems(subscription.chargebeeCustomerId, {
        subscription_items: [{ item_price_id: targetPrice.id, quantity: 1 }],
        auto_collection: autoCollection,
      } as any);
      chargebeeSubscriptionId = result.subscription.id;
    }

    if (result.subscription?.current_term_start && result.subscription?.current_term_end) {
      currentPeriodStart = new Date(result.subscription.current_term_start * 1000);
      currentPeriodEnd = new Date(result.subscription.current_term_end * 1000);
    }
  } catch (error: any) {
    logger.error('[Chargebee Service] Error assigning plan to organization:', error);
    throw new Error(`Failed to update Chargebee subscription: ${error.message}`);
  }

  await subscriptionRepository.update({
    where: { organizationId },
    data: {
      chargebeeSubscriptionId,
      planId,
      status: 'active',
      viewsLimit: targetPlan.limits.views,
      submissionsLimit: targetPlan.limits.submissions,
      emailsLimit: targetPlan.limits.emails,
      aiCreditsLimit: targetPlan.limits.aiCredits,
      currentPeriodStart,
      currentPeriodEnd,
      // Assigning a catalog plan abandons any pending (unpaid) enterprise
      // deal — clear its terms so a later past_due goes through ordinary
      // dunning instead of the stale enterprise-checkout flow.
      enterpriseCurrency: null,
      enterprisePeriod: null,
      enterprisePriceInSmallestUnit: null,
      enterprisePendingActivation: false,
    },
  });
  invalidateAIBudgetCache(organizationId);

  logger.info('[Chargebee Service] Assigned plan to organization:', organizationId, planId);
};
