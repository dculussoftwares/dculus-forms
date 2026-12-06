jest.mock('@dculus/utils', () => ({ trackEvent: jest.fn() }));

import { trackEvent } from '@dculus/utils';
import {
  checkoutCompletion,
  pricingPath,
  pricingSourceFromSearch,
  trackCheckoutCompleted,
  trackCheckoutStarted,
  trackPaywallShown,
  trackPricingViewed,
} from '../upgradeAnalytics';

describe('upgradeAnalytics', () => {
  beforeEach(() => jest.clearAllMocks());

  it('reads a known pricing source and defaults to direct', () => {
    expect(pricingSourceFromSearch('?source=paywall')).toBe('paywall');
    expect(pricingSourceFromSearch('?source=limit_banner&x=1')).toBe('limit_banner');
    expect(pricingSourceFromSearch('?source=evil')).toBe('direct');
    expect(pricingSourceFromSearch('')).toBe('direct');
  });

  it('builds pricing links with a source', () => {
    expect(pricingPath('checkout_cancel')).toBe('/pricing?source=checkout_cancel');
    expect(pricingSourceFromSearch(pricingPath('paywall').split('?')[1])).toBe('paywall');
  });

  it('sends the upgrade-intent events', () => {
    trackPricingViewed('upgrade_button', 'upgrade_modal');
    trackCheckoutStarted({ kind: 'plan', surface: 'pricing_page', plan: 'starter', period: 'yearly', currency: 'INR' });
    trackCheckoutCompleted({ confirmed: true, plan: 'starter' });
    trackPaywallShown('ai_credits', 'ai_editor');

    expect(trackEvent).toHaveBeenNthCalledWith(1, 'pricing_viewed', { source: 'upgrade_button', surface: 'upgrade_modal' });
    expect(trackEvent).toHaveBeenNthCalledWith(2, 'checkout_started', {
      kind: 'plan',
      surface: 'pricing_page',
      target_plan: 'starter',
      period: 'yearly',
      currency: 'INR',
      addon_id: undefined,
    });
    expect(trackEvent).toHaveBeenNthCalledWith(3, 'checkout_completed', { confirmed: true, new_plan: 'starter' });
    expect(trackEvent).toHaveBeenNthCalledWith(4, 'paywall_shown', { gate: 'ai_credits', surface: 'ai_editor' });
  });

  describe('checkoutCompletion', () => {
    const base = { paidActive: false, planId: 'starter', reflectsCheckout: false, syncState: 'pending' as const, timedOut: false };

    it('waits while the old paid plan is showing and the hosted-page sync is still running', () => {
      expect(checkoutCompletion({ ...base, paidActive: true })).toBeNull();
      expect(checkoutCompletion(base)).toBeNull();
    });

    it('reports the new plan once the subscription reflects this checkout', () => {
      expect(checkoutCompletion({ ...base, paidActive: true, planId: 'advanced', reflectsCheckout: true })).toEqual({
        confirmed: true,
        plan: 'advanced',
      });
    });

    it('omits the plan when a paid plan is active but this checkout could not be confirmed', () => {
      expect(checkoutCompletion({ ...base, paidActive: true, syncState: 'unsynced' })).toEqual({ confirmed: true });
    });

    it('reports an unconfirmed checkout when the wait timed out', () => {
      expect(checkoutCompletion({ ...base, timedOut: true, syncState: 'unsynced' })).toEqual({ confirmed: false });
    });
  });
});
