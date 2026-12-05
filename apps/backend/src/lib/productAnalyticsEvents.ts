/**
 * Pure helpers that turn domain data into product-analytics (OpenPanel) event properties.
 * No I/O here, so every rule is unit-tested in __tests__/productAnalyticsEvents.test.ts.
 * See docs/analytics/TRACKING_PLAN.md for the events they feed.
 */
import type { ProductEventName, ProductEventProperties } from './productAnalytics.js';

// ---------------------------------------------------------------------------------------------
// Sign-up method
// ---------------------------------------------------------------------------------------------

export type SignupMethod = 'email' | 'email_otp' | 'magic_link' | 'google' | 'microsoft' | 'admin' | 'other';

/** How a better-auth user was created, from the endpoint path that created it. */
export function signupMethodFromAuthPath(
  path: string | null | undefined,
  params?: Record<string, unknown> | null
): SignupMethod {
  if (!path) return 'other';
  if (path === '/sign-up/email') return 'email';
  if (path === '/sign-in/email-otp') return 'email_otp';
  if (path.startsWith('/magic-link')) return 'magic_link';
  if (path.startsWith('/admin/')) return 'admin';
  if (path.startsWith('/callback/') || path.startsWith('/oauth2/callback/') || path === '/one-tap/callback') {
    const provider = String(params?.id ?? params?.providerId ?? path.split('/').pop() ?? '').toLowerCase();
    if (path === '/one-tap/callback' || provider === 'google') return 'google';
    if (provider === 'microsoft') return 'microsoft';
  }
  return 'other';
}

// ---------------------------------------------------------------------------------------------
// Plans
// ---------------------------------------------------------------------------------------------

const PLAN_RANK: Record<string, number> = { free: 0, starter: 1, advanced: 2, enterprise: 3 };

/** free < starter < advanced < enterprise; undefined for a plan this code does not know. */
export function planRank(planId: string | null | undefined): number | undefined {
  if (!planId) return undefined;
  return PLAN_RANK[planId.toLowerCase()];
}

export type PlanChange = 'started' | 'upgraded' | 'downgraded';

/**
 * Classifies a plan move. Leaving free (or having no plan) for a paid plan is `started`; other
 * moves compare ranks. An unknown paid plan only counts as `started` (from free), never as an
 * up/downgrade, since its rank is not known.
 */
export function describePlanChange(previousPlanId: string | null | undefined, nextPlanId: string | null | undefined): PlanChange | null {
  if (!nextPlanId || previousPlanId === nextPlanId) return null;
  const wasFree = !previousPlanId || previousPlanId === 'free';
  if (wasFree) return nextPlanId === 'free' ? null : 'started';
  const before = planRank(previousPlanId);
  const after = planRank(nextPlanId);
  if (before === undefined || after === undefined || before === after) return null;
  return after > before ? 'upgraded' : 'downgraded';
}

// ---------------------------------------------------------------------------------------------
// Usage limits
// ---------------------------------------------------------------------------------------------

export const USAGE_THRESHOLDS = [80, 100] as const;
export type UsageThreshold = (typeof USAGE_THRESHOLDS)[number];

/**
 * The highest threshold (percent of `limit`) that usage crossed going from `previous` to
 * `current`, or null. Counters reset every billing period, so a threshold fires at most once
 * per limit per period. Unlimited (null) or zero limits never fire.
 */
export function usageThresholdCrossed(
  previous: number,
  current: number,
  limit: number | null | undefined
): UsageThreshold | null {
  if (limit === null || limit === undefined || limit <= 0) return null;
  let crossed: UsageThreshold | null = null;
  for (const threshold of USAGE_THRESHOLDS) {
    const mark = (limit * threshold) / 100;
    if (previous < mark && current >= mark) crossed = threshold;
  }
  return crossed;
}

// ---------------------------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------------------------

/** Number of fields across all pages of a (serialized) form schema. */
export function countSchemaFields(schema: unknown): number {
  const pages = (schema as { pages?: Array<{ fields?: unknown[] }> } | null)?.pages;
  if (!Array.isArray(pages)) return 0;
  return pages.reduce((total, page) => total + (Array.isArray(page?.fields) ? page.fields.length : 0), 0);
}

export type FormCreationSource = 'template' | 'quiz' | 'blank' | 'ai';

/**
 * Where a new form came from, as far as the createForm input reveals it: a template id, the quiz
 * wizard (settings.quiz enabled), an empty schema (the "start blank" path) or a generated schema
 * (the AI wizard, the only other caller that sends fields).
 */
export function deriveFormCreationSource(input: {
  hasTemplateId: boolean;
  quizEnabled?: boolean;
  fieldCount: number;
}): FormCreationSource {
  if (input.hasTemplateId) return 'template';
  if (input.quizEnabled) return 'quiz';
  return input.fieldCount === 0 ? 'blank' : 'ai';
}

// ---------------------------------------------------------------------------------------------
// Automations
// ---------------------------------------------------------------------------------------------

/** Node count and the distinct action types of an automation graph (sorted, comma-joined). */
export function describeAutomationGraph(graph: unknown): {
  node_count: number;
  action_count: number;
  action_types: string;
} {
  const nodes = (graph as { nodes?: Array<{ type?: string; data?: { actionType?: unknown } }> } | null)?.nodes;
  if (!Array.isArray(nodes)) return { node_count: 0, action_count: 0, action_types: '' };
  const actions = nodes.filter((node) => node?.type === 'action');
  const types = new Set(
    actions.map((node) => node?.data?.actionType).filter((type): type is string => typeof type === 'string' && !!type)
  );
  return {
    node_count: nodes.length,
    action_count: actions.length,
    action_types: [...types].sort().join(','),
  };
}

// ---------------------------------------------------------------------------------------------
// Chargebee webhooks → revenue events
// ---------------------------------------------------------------------------------------------

/** What a webhook did to the organization's subscription row (from syncSubscriptionFromWebhook). */
export interface SubscriptionSyncResult {
  organizationId: string;
  previousPlanId: string | null;
  previousStatus: string | null;
  planId: string;
  status: string;
}

export interface DescribedEvent {
  name: ProductEventName;
  properties: ProductEventProperties;
}

const CHARGEBEE_PERIOD = /-(monthly|yearly)$/i;

function organizationIdFromCustomer(customerId: unknown): string | undefined {
  return typeof customerId === 'string' && customerId.startsWith('org_') ? customerId.slice('org_'.length) : undefined;
}

function planItem(subscription: any): any {
  const items = Array.isArray(subscription?.subscription_items) ? subscription.subscription_items : [];
  return items.find((item: any) => item?.item_type === 'plan') ?? items[0];
}

function billingPeriod(subscription: any): string | undefined {
  const priceId = planItem(subscription)?.item_price_id;
  const match = typeof priceId === 'string' ? CHARGEBEE_PERIOD.exec(priceId) : null;
  return match ? match[1].toLowerCase() : undefined;
}

const CHARGEBEE_PRICE_SUFFIX = /-(usd|inr)-(monthly|yearly)$/;

/**
 * Plan id of a subscription: `item_id`, else `item_price_id` with its `-{currency}-{period}` suffix
 * stripped (the same fallback `syncSubscriptionFromWebhook` uses).
 */
function planFromSubscription(subscription: any): string | undefined {
  const item = planItem(subscription);
  const itemId = item?.item_id;
  if (typeof itemId === 'string' && itemId) return itemId.toLowerCase();
  const priceId = item?.item_price_id;
  if (typeof priceId !== 'string' || !priceId) return undefined;
  return priceId.toLowerCase().replace(CHARGEBEE_PRICE_SUFFIX, '') || undefined;
}

/** Chargebee amounts are in the currency's smallest unit (cents/paise). */
function majorUnits(minor: unknown): number | undefined {
  return typeof minor === 'number' && Number.isFinite(minor) ? minor / 100 : undefined;
}

/**
 * Turns one processed Chargebee webhook into product events.
 *
 * Subscription lifecycle events are only described when `sync` says the event was applied to the
 * organization's subscription row (stale, foreign and ignored events return a null sync). Payment
 * and refund events describe money that moved, so they are reported whenever the webhook was
 * processed, even if the subscription row ignored it as stale.
 */
export function describeChargebeeEvent(event: any, sync: SubscriptionSyncResult | null | undefined): DescribedEvent[] {
  const eventType = String(event?.event_type ?? '');
  const content = event?.content ?? {};
  const subscription = content.subscription;
  const transaction = content.transaction;
  const invoice = content.invoice;

  const organizationId =
    sync?.organizationId ??
    organizationIdFromCustomer(subscription?.customer_id) ??
    organizationIdFromCustomer(content.customer?.id) ??
    organizationIdFromCustomer(transaction?.customer_id) ??
    organizationIdFromCustomer(invoice?.customer_id);

  const currency =
    (typeof transaction?.currency_code === 'string' && transaction.currency_code) ||
    (typeof invoice?.currency_code === 'string' && invoice.currency_code) ||
    (typeof subscription?.currency_code === 'string' && subscription.currency_code) ||
    undefined;
  const plan = sync?.planId ?? planFromSubscription(subscription);
  const period = billingPeriod(subscription);
  const mrr = majorUnits(subscription?.mrr);
  const base: ProductEventProperties = {
    organization_id: organizationId,
    plan,
    period,
    currency,
    chargebee_event: eventType,
  };

  if (eventType === 'payment_succeeded') {
    const minor = typeof transaction?.amount === 'number' ? transaction.amount : invoice?.amount_paid;
    const amount = majorUnits(minor);
    if (!amount || amount <= 0) return planChangeEvents(base, sync, mrr);
    // `__revenue` is OpenPanel's revenue property (smallest currency unit, like its revenue() helper).
    const payment: DescribedEvent = {
      name: 'payment_succeeded',
      properties: { ...base, amount, mrr, __revenue: minor as number },
    };
    // payment_succeeded syncs the subscription it carries, so it can be the webhook that applies a
    // plan change; a later subscription_changed then sees no change. Report the change here.
    return [payment, ...planChangeEvents(base, sync, mrr)];
  }

  if (eventType === 'payment_failed') {
    const attempts = Array.isArray(invoice?.dunning_attempts) ? invoice.dunning_attempts.length : undefined;
    return [
      {
        name: 'payment_failed',
        properties: { ...base, amount: majorUnits(transaction?.amount ?? invoice?.amount_due), attempt: attempts },
      },
    ];
  }

  // Only a completed refund counts: `refund_initiated` can still fail at the gateway, and the same
  // refund later arrives as `payment_refunded` under a different event id.
  if (eventType === 'payment_refunded') {
    const amount = majorUnits(transaction?.amount ?? content.credit_note?.total);
    if (!amount) return [];
    return [{ name: 'refund_issued', properties: { ...base, amount } }];
  }

  if (!eventType.startsWith('subscription_') || !sync) return [];

  const lifecycle = lifecycleProperties(base, sync, mrr);

  if (eventType === 'subscription_cancellation_scheduled') {
    return [{ name: 'subscription_cancelled', properties: { ...lifecycle, cancel_type: 'scheduled' } }];
  }

  if (
    (eventType === 'subscription_cancelled' || eventType === 'subscription_deleted') &&
    sync.status === 'cancelled' &&
    sync.previousStatus !== 'cancelled'
  ) {
    return [{ name: 'subscription_cancelled', properties: { ...lifecycle, cancel_type: 'ended' } }];
  }

  if (
    eventType === 'subscription_reactivated' ||
    eventType === 'subscription_resumed' ||
    eventType === 'subscription_scheduled_cancellation_removed'
  ) {
    return [{ name: 'subscription_reactivated', properties: lifecycle }];
  }

  return planChangeEvents(base, sync, mrr);
}

function lifecycleProperties(
  base: ProductEventProperties,
  sync: SubscriptionSyncResult,
  mrr: number | undefined
): ProductEventProperties {
  return { ...base, plan: sync.planId, previous_plan: sync.previousPlanId ?? undefined, status: sync.status, mrr };
}

/** The plan-change event (started/upgraded/downgraded) a sync applied, if any. */
function planChangeEvents(
  base: ProductEventProperties,
  sync: SubscriptionSyncResult | null | undefined,
  mrr: number | undefined
): DescribedEvent[] {
  if (!sync) return [];
  const lifecycle = lifecycleProperties(base, sync, mrr);
  const change = describePlanChange(sync.previousPlanId, sync.planId);
  if (change === 'started') {
    return [{ name: 'subscription_started', properties: { ...lifecycle, mrr_delta: mrr } }];
  }
  if (change === 'upgraded') return [{ name: 'subscription_upgraded', properties: lifecycle }];
  if (change === 'downgraded') return [{ name: 'subscription_downgraded', properties: lifecycle }];
  return [];
}

// ---------------------------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------------------------

/** Whole hours between two instants (never negative). */
export function hoursBetween(from: Date, to: Date): number {
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / 3_600_000));
}
