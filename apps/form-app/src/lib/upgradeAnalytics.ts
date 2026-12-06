import { trackEvent } from '@dculus/utils';

/**
 * Browser-only upgrade-intent events (OpenPanel). Everything that changes billing data
 * (subscriptions, payments) is tracked by the backend from Chargebee webhooks instead; these
 * record intent: seeing prices, opening checkout or the billing portal, hitting a paywall.
 * The current plan and organization are on every event already (see useProductAnalyticsIdentity).
 */

export type PricingSource = 'menu' | 'limit_banner' | 'upgrade_button' | 'paywall' | 'checkout_cancel' | 'direct';

const PRICING_SOURCES: readonly PricingSource[] = [
  'menu',
  'limit_banner',
  'upgrade_button',
  'paywall',
  'checkout_cancel',
  'direct',
];

/** `source` from a /pricing URL query string; anything unknown or missing is `direct`. */
export function pricingSourceFromSearch(search: string): PricingSource {
  const value = new URLSearchParams(search).get('source');
  return (PRICING_SOURCES as readonly string[]).includes(value ?? '') ? (value as PricingSource) : 'direct';
}

/** Link to the pricing page that records where the visitor came from. */
export function pricingPath(source: PricingSource): string {
  return `/pricing?source=${source}`;
}

export type PricingSurface = 'pricing_page' | 'upgrade_modal';

export function trackPricingViewed(source: PricingSource, surface: PricingSurface): void {
  trackEvent('pricing_viewed', { source, surface });
}

export interface CheckoutDetails {
  kind: 'plan' | 'addon' | 'enterprise';
  surface: PricingSurface | 'billing_settings';
  /** Target plan (kind `plan`). */
  plan?: string;
  period?: 'monthly' | 'yearly';
  currency?: string;
  addonId?: string;
}

export function trackCheckoutStarted(details: CheckoutDetails): void {
  trackEvent('checkout_started', {
    kind: details.kind,
    surface: details.surface,
    target_plan: details.plan,
    period: details.period,
    currency: details.currency,
    addon_id: details.addonId,
  });
}

export function trackCheckoutCompleted(details: { confirmed: boolean; plan?: string }): void {
  trackEvent('checkout_completed', { confirmed: details.confirmed, new_plan: details.plan });
}

/** Hosted-page sync on the checkout success page: still running, applied, or failed/not possible. */
export type CheckoutSyncState = 'pending' | 'synced' | 'unsynced';

/**
 * What `checkout_completed` should report on the success page, or null to keep waiting.
 * - The paid plan is active and known to come from this checkout (hosted page synced, or the
 *   subscription changed while the page watched): confirmed, with the new plan.
 * - The wait timed out: not confirmed, no plan.
 * - A paid plan is active but the hosted-page sync could not confirm it (it may be the plan from
 *   before an upgrade): confirmed, without a plan rather than a possibly wrong one.
 */
export function checkoutCompletion(input: {
  paidActive: boolean;
  planId?: string;
  reflectsCheckout: boolean;
  syncState: CheckoutSyncState;
  timedOut: boolean;
}): { confirmed: boolean; plan?: string } | null {
  if (input.paidActive && input.reflectsCheckout) return { confirmed: true, plan: input.planId };
  if (input.timedOut) return { confirmed: false };
  if (input.paidActive && input.syncState === 'unsynced') return { confirmed: true };
  return null;
}

export function trackCheckoutCancelled(): void {
  trackEvent('checkout_cancelled');
}

export function trackBillingPortalOpened(): void {
  trackEvent('billing_portal_opened');
}

export type PaywallGate = 'usage_limit' | 'ai_credits';

export function trackPaywallShown(gate: PaywallGate, surface: string): void {
  trackEvent('paywall_shown', { gate, surface });
}
