import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createChargebeeCustomer,
  createFreeSubscription,
  createCheckoutHostedPage,
  createPortalSession,
  getChargebeeSubscription,
  cancelChargebeeSubscription,
  reactivateChargebeeSubscription,
  syncSubscriptionFromWebhook,
  syncFromHostedPage,
  handleSubscriptionRenewal,
  getAvailablePlans,
  setEnterpriseSubscription,
  getEnterpriseCheckoutUrl,
  invalidatePlansCache,
  getAdminPlanCatalog,
  createPlan,
  updatePlan,
  archivePlan,
  unarchivePlan,
  applyPlanLimitsToOrganizations,
  changeOrganizationPlan,
  getAdminAddonCatalog,
  createAddon,
  updateAddon,
  getAvailableAddons,
  createAddonCheckoutHostedPage,
  resyncSubscriptionsForAddon,
  cancelSubscriptionImmediately,
} from '../chargebeeService.js';
import { resetUsageCounters } from '../../subscriptions/usageService.js';
import { subscriptionRepository, organizationRepository } from '../../repositories/index.js';
import { logger } from '../../lib/logger.js';
import { invalidateAIBudgetCache } from '../aiUsageService.js';
import * as Sentry from '@sentry/node';
import { trackServerEvent } from '../../lib/productAnalytics.js';

// Mock dependencies
vi.mock('chargebee', () => {
  const mockChargebee = {
    customer: {
      create: vi.fn(),
      retrieve: vi.fn(),
    },
    hostedPage: {
      checkoutNewForItems: vi.fn(),
      checkoutExistingForItems: vi.fn(),
      retrieve: vi.fn(),
      acknowledge: vi.fn(),
    },
    portalSession: {
      create: vi.fn(),
    },
    subscription: {
      retrieve: vi.fn(),
      cancel: vi.fn(),
      cancelForItems: vi.fn(),
      reactivate: vi.fn(),
      createWithItems: vi.fn(),
      updateForItems: vi.fn(),
      list: vi.fn(),
    },
    itemPrice: {
      list: vi.fn(),
      retrieve: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    entitlement: {
      list: vi.fn(),
      create: vi.fn(),
    },
    item: {
      retrieve: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      list: vi.fn(),
    },
  };
  return {
    default: vi.fn(function() {
      return mockChargebee;
    }),
    __mockChargebee: mockChargebee, // Export for access in tests
  };
});
vi.mock('../../subscriptions/usageService.js');
vi.mock('../../repositories/index.js');
vi.mock('../aiUsageService.js', () => ({ invalidateAIBudgetCache: vi.fn() }));
vi.mock('@sentry/node', () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
// The enterprise checkout flow looks up the org owner (to email the payment
// link) via raw prisma and sends via emailService — mock both so tests stay
// hermetic (no DB, no SMTP).
vi.mock('../../lib/prisma.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/prisma.js')>();
  return {
    ...actual,
    prisma: {
      organization: { findUnique: vi.fn().mockResolvedValue(null) },
      subscription: { update: vi.fn() },
    },
  };
});
vi.mock('../emailService.js', () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../lib/productAnalytics.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/productAnalytics.js')>()),
  trackServerEvent: vi.fn(),
}));

const Chargebee = await import('chargebee') as any;
const mockChargebee = Chargebee.__mockChargebee;

// Plans have no hardcoded fallback — limits come only from Chargebee entitlements.
// Seed a default catalog (free / starter / advanced) for tests that sync or create
// subscriptions; individual tests override with their own mocks.
const TEST_CATALOG = [
  { id: 'free', name: 'Free', price: 0, limits: ['10000', '1000', '100', '200'] },
  { id: 'starter', name: 'Starter', price: 1200, limits: ['Unlimited', '10000', '5000', '2000'] },
  { id: 'advanced', name: 'Advanced', price: 3000, limits: ['Unlimited', '100000', '50000', '20000'] },
  { id: 'pro-plus', name: 'Pro Plus', price: 5000, limits: ['Unlimited', '50000', '20000', '10000'] },
];
const FEATURES = ['form_views', 'form_submissions', 'emails_sent', 'ai_credits'];
const seedCatalog = () => {
  mockChargebee.itemPrice.list.mockResolvedValue({
    list: TEST_CATALOG.map((p) => ({
      item_price: {
        id: `${p.id}-usd-monthly`,
        item_id: p.id,
        item_type: 'plan',
        status: 'active',
        currency_code: 'USD',
        price: p.price,
        period_unit: 'month',
      },
    })),
  });
  mockChargebee.entitlement.list.mockResolvedValue({
    list: TEST_CATALOG.flatMap((p) =>
      FEATURES.map((f, i) => ({
        entitlement: { entity_id: `${p.id}-usd-monthly`, feature_id: f, value: p.limits[i] },
      }))
    ),
  });
  mockChargebee.item.retrieve.mockImplementation(async (id: string) => ({
    item: {
      id,
      name: TEST_CATALOG.find((p) => p.id === id)?.name ?? id,
      enabled_for_checkout: true,
      status: 'active',
    },
  }));
  mockChargebee.item.list.mockResolvedValue({
    list: TEST_CATALOG.map((p) => ({ item: { id: p.id, name: p.name, status: 'active' } })),
  });
};

describe('Chargebee Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset all mock functions
    vi.mocked(subscriptionRepository.findUnique).mockReset();
    // Webhook sync skips events for organizations that no longer exist.
    vi.mocked(organizationRepository.findUnique).mockResolvedValue({ id: 'org-123' } as any);
    mockChargebee.customer.create.mockReset();
    mockChargebee.customer.retrieve.mockReset();
    mockChargebee.hostedPage.checkoutNewForItems.mockReset();
    mockChargebee.hostedPage.checkoutExistingForItems.mockReset();
    mockChargebee.hostedPage.retrieve.mockReset();
    mockChargebee.hostedPage.acknowledge.mockReset();
    mockChargebee.portalSession.create.mockReset();
    mockChargebee.subscription.retrieve.mockReset();
    mockChargebee.subscription.cancel.mockReset();
    mockChargebee.subscription.reactivate.mockReset();
    mockChargebee.subscription.createWithItems.mockReset();
    mockChargebee.subscription.updateForItems.mockReset();
    mockChargebee.subscription.list.mockReset();
    mockChargebee.subscription.list.mockResolvedValue({ list: [] });
    mockChargebee.itemPrice.list.mockReset();
    mockChargebee.itemPrice.retrieve.mockReset();
    mockChargebee.itemPrice.create.mockReset();
    mockChargebee.itemPrice.update.mockReset();
    mockChargebee.entitlement.list.mockReset();
    mockChargebee.entitlement.create.mockReset();
    mockChargebee.item.retrieve.mockReset();
    mockChargebee.item.create.mockReset();
    mockChargebee.item.update.mockReset();
    mockChargebee.item.list.mockReset();
    seedCatalog();
    invalidatePlansCache();

    process.env.CHARGEBEE_SITE = 'test-site';
    process.env.CHARGEBEE_API_KEY = 'test-api-key';
    process.env.FRONTEND_URL = 'https://app.example.com';

    // Clear the module-level cache by reimporting or manipulating time
    // The cache uses Date.now() to check expiration, so we can bust it by using fake timers
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-01T00:00:00.000Z'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    delete process.env.FRONTEND_URL;
  });

  describe('createChargebeeCustomer', () => {
    it('should create Chargebee customer successfully', async () => {
      mockChargebee.customer.create.mockResolvedValue({
        customer: { id: 'org_123' },
      });

      const result = await createChargebeeCustomer('org-123', 'Acme Corp', 'admin@acme.com');

      expect(mockChargebee.customer.create).toHaveBeenCalledWith({
        id: 'org_org-123',
        email: 'admin@acme.com',
        first_name: 'Acme Corp',
        company: 'Acme Corp',
      });
      expect(result).toBe('org_123');
    });

    it('should handle customer creation errors', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      mockChargebee.customer.create.mockRejectedValue(new Error('API error'));

      await expect(
        createChargebeeCustomer('org-123', 'Acme Corp', 'admin@acme.com')
      ).rejects.toThrow('Failed to create Chargebee customer: API error');

      expect(loggerError).toHaveBeenCalled();
      loggerError.mockRestore();
    });
  });

  describe('createFreeSubscription', () => {
    it('should create a real $0 Chargebee subscription and use its id locally', async () => {
      mockChargebee.subscription.createWithItems.mockResolvedValue({
        subscription: { id: 'chargebee_sub_free_1' },
      });
      vi.mocked(subscriptionRepository.createSubscription).mockResolvedValue({} as any);

      await createFreeSubscription('org-123', 'cust_123');

      expect(mockChargebee.subscription.createWithItems).toHaveBeenCalledWith(
        'cust_123',
        expect.objectContaining({
          subscription_items: [{ item_price_id: 'free-usd-monthly', quantity: 1 }],
          auto_collection: 'off',
        })
      );

      expect(subscriptionRepository.createSubscription).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'sub_org-123',
          organizationId: 'org-123',
          chargebeeCustomerId: 'cust_123',
          chargebeeSubscriptionId: 'chargebee_sub_free_1',
          planId: 'free',
          status: 'active',
          viewsUsed: 0,
          submissionsUsed: 0,
          viewsLimit: 10000,
          submissionsLimit: 1000,
          aiCreditsLimit: 200,
        })
      );
    });

    it('should set period end to one month from now when Chargebee does not return term dates', async () => {
      mockChargebee.subscription.createWithItems.mockResolvedValue({
        subscription: { id: 'chargebee_sub_free_2' },
      });
      vi.mocked(subscriptionRepository.createSubscription).mockResolvedValue({} as any);

      await createFreeSubscription('org-123', 'cust_123');

      const call = vi.mocked(subscriptionRepository.createSubscription).mock.calls[0][0];
      const periodStart = call.currentPeriodStart;
      const periodEnd = call.currentPeriodEnd;

      const expectedEndDate = new Date(periodStart);
      expectedEndDate.setMonth(expectedEndDate.getMonth() + 1);

      expect(new Date(periodEnd).getMonth()).toBe(expectedEndDate.getMonth());
    });

    it('should use Chargebee current_term_start/end when present', async () => {
      mockChargebee.subscription.createWithItems.mockResolvedValue({
        subscription: {
          id: 'chargebee_sub_free_3',
          current_term_start: 1704067200,
          current_term_end: 1706745600,
        },
      });
      vi.mocked(subscriptionRepository.createSubscription).mockResolvedValue({} as any);

      await createFreeSubscription('org-123', 'cust_123');

      expect(subscriptionRepository.createSubscription).toHaveBeenCalledWith(
        expect.objectContaining({
          chargebeeSubscriptionId: 'chargebee_sub_free_3',
          currentPeriodStart: new Date(1704067200 * 1000),
          currentPeriodEnd: new Date(1706745600 * 1000),
        })
      );
    });

    it('should fail open: keep creating the local record when Chargebee is unreachable', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      mockChargebee.subscription.createWithItems.mockRejectedValue(new Error('Chargebee down'));
      vi.mocked(subscriptionRepository.createSubscription).mockResolvedValue({} as any);

      await createFreeSubscription('org-123', 'cust_123');

      expect(vi.mocked(Sentry.captureException)).toHaveBeenCalled();
      expect(subscriptionRepository.createSubscription).toHaveBeenCalledWith(
        expect.objectContaining({
          chargebeeSubscriptionId: null,
          planId: 'free',
          aiCreditsLimit: 200,
        })
      );

      loggerError.mockRestore();
    });

    it('should handle subscription creation errors', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      mockChargebee.subscription.createWithItems.mockResolvedValue({
        subscription: { id: 'chargebee_sub_free_4' },
      });
      vi.mocked(subscriptionRepository.createSubscription).mockRejectedValue(
        new Error('Database error')
      );

      await expect(createFreeSubscription('org-123', 'cust_123')).rejects.toThrow(
        'Failed to create free subscription: Database error'
      );

      expect(loggerError).toHaveBeenCalled();
      loggerError.mockRestore();
    });
  });

  describe('createCheckoutHostedPage', () => {
    it('should create checkout hosted page with custom URL', async () => {
      mockChargebee.hostedPage.checkoutNewForItems.mockResolvedValue({
        hosted_page: {
          url: 'https://chargebee.com/checkout/abc123',
          id: 'hp_123',
        },
      });

      const result = await createCheckoutHostedPage('cust_123', 'starter-usd-monthly');

      expect(mockChargebee.hostedPage.checkoutNewForItems).toHaveBeenCalledWith({
        subscription_items: [
          {
            item_price_id: 'starter-usd-monthly',
            quantity: 1,
          },
        ],
        customer: {
          id: 'cust_123',
        },
        redirect_url: 'https://app.example.com/subscription/success',
        cancel_url: 'https://app.example.com/subscription/cancel',
      });
      expect(result).toEqual({
        url: 'https://chargebee.com/checkout/abc123',
        id: 'hp_123',
      });
    });

    it('swaps items on the existing subscription instead of opening a second one', async () => {
      mockChargebee.hostedPage.checkoutExistingForItems.mockResolvedValue({
        hosted_page: { url: 'https://chargebee.com/checkout/existing', id: 'hp_existing' },
      });

      const result = await createCheckoutHostedPage('cust_123', 'starter-usd-monthly', 'sub_free');

      expect(mockChargebee.hostedPage.checkoutExistingForItems).toHaveBeenCalledWith({
        subscription: { id: 'sub_free', auto_collection: 'on' },
        subscription_items: [{ item_price_id: 'starter-usd-monthly', quantity: 1 }],
        replace_items_list: true,
        redirect_url: 'https://app.example.com/subscription/success',
        cancel_url: 'https://app.example.com/subscription/cancel',
      });
      expect(mockChargebee.hostedPage.checkoutNewForItems).not.toHaveBeenCalled();
      expect(result).toEqual({ url: 'https://chargebee.com/checkout/existing', id: 'hp_existing' });
    });

    it('should use default URL when FRONTEND_URL is not set', async () => {
      delete process.env.FRONTEND_URL;
      mockChargebee.hostedPage.checkoutNewForItems.mockResolvedValue({
        hosted_page: {
          url: 'https://chargebee.com/checkout/xyz',
          id: 'hp_456',
        },
      });

      await createCheckoutHostedPage('cust_123', 'advanced-inr-yearly');

      expect(mockChargebee.hostedPage.checkoutNewForItems).toHaveBeenCalledWith(
        expect.objectContaining({
          redirect_url: 'http://localhost:3000/subscription/success',
          cancel_url: 'http://localhost:3000/subscription/cancel',
        })
      );
    });

    it('should handle checkout creation errors', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      mockChargebee.hostedPage.checkoutNewForItems.mockRejectedValue(new Error('API error'));

      await expect(
        createCheckoutHostedPage('cust_123', 'starter-usd-monthly')
      ).rejects.toThrow('Failed to create checkout page: API error');

      expect(loggerError).toHaveBeenCalled();
      loggerError.mockRestore();
    });

    it("keeps Chargebee's error code on checkout failures", async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      mockChargebee.hostedPage.checkoutNewForItems.mockRejectedValue(
        Object.assign(new Error("No applicable gateway's found"), {
          api_error_code: 'configuration_incompatible',
          error_code: 'no_applicable_gateway',
        })
      );

      await expect(
        createCheckoutHostedPage('cust_123', 'starter-usd-monthly')
      ).rejects.toMatchObject({ chargebeeErrorCode: 'no_applicable_gateway' });
      loggerError.mockRestore();
    });
  });

  describe('createPortalSession', () => {
    it('should create portal session successfully', async () => {
      mockChargebee.portalSession.create.mockResolvedValue({
        portal_session: {
          access_url: 'https://chargebee.com/portal/abc123',
        },
      });

      const result = await createPortalSession('cust_123');

      expect(mockChargebee.portalSession.create).toHaveBeenCalledWith({
        customer: {
          id: 'cust_123',
        },
      });
      expect(result).toBe('https://chargebee.com/portal/abc123');
    });

    it('should handle portal session creation errors', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      mockChargebee.portalSession.create.mockRejectedValue(new Error('API error'));

      await expect(createPortalSession('cust_123')).rejects.toThrow(
        'Failed to create portal session: API error'
      );

      expect(loggerError).toHaveBeenCalled();
      loggerError.mockRestore();
    });
  });

  describe('getChargebeeSubscription', () => {
    it('should retrieve subscription successfully', async () => {
      const mockSubscription = {
        id: 'sub_123',
        status: 'active',
        plan_id: 'starter',
      };

      mockChargebee.subscription.retrieve.mockResolvedValue({
        subscription: mockSubscription,
      });

      const result = await getChargebeeSubscription('sub_123');

      expect(mockChargebee.subscription.retrieve).toHaveBeenCalledWith('sub_123');
      expect(result).toEqual(mockSubscription);
    });

    it('should handle subscription retrieval errors', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      mockChargebee.subscription.retrieve.mockRejectedValue(new Error('Not found'));

      await expect(getChargebeeSubscription('sub_123')).rejects.toThrow(
        'Failed to retrieve subscription: Not found'
      );

      expect(loggerError).toHaveBeenCalled();
      loggerError.mockRestore();
    });
  });

  describe('cancelChargebeeSubscription', () => {
    it('should cancel subscription at end of term by default', async () => {
      mockChargebee.subscription.cancelForItems.mockResolvedValue({});

      await cancelChargebeeSubscription('sub_123');

      expect(mockChargebee.subscription.cancelForItems).toHaveBeenCalledWith('sub_123', {
        end_of_term: true,
      });
    });

    it('should cancel subscription immediately when specified', async () => {
      mockChargebee.subscription.cancelForItems.mockResolvedValue({});

      await cancelChargebeeSubscription('sub_123', false);

      expect(mockChargebee.subscription.cancelForItems).toHaveBeenCalledWith('sub_123', {
        end_of_term: false,
      });
    });

    it('should handle cancellation errors', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      mockChargebee.subscription.cancelForItems.mockRejectedValue(new Error('Cancel failed'));

      await expect(cancelChargebeeSubscription('sub_123')).rejects.toThrow(
        'Failed to cancel subscription: Cancel failed'
      );

      expect(loggerError).toHaveBeenCalled();
      loggerError.mockRestore();
    });
  });

  describe('reactivateChargebeeSubscription', () => {
    it('should reactivate subscription successfully', async () => {
      mockChargebee.subscription.reactivate.mockResolvedValue({});

      await reactivateChargebeeSubscription('sub_123');

      expect(mockChargebee.subscription.reactivate).toHaveBeenCalledWith('sub_123');
    });

    it('should handle reactivation errors', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      mockChargebee.subscription.reactivate.mockRejectedValue(new Error('Reactivate failed'));

      await expect(reactivateChargebeeSubscription('sub_123')).rejects.toThrow(
        'Failed to reactivate subscription: Reactivate failed'
      );

      expect(loggerError).toHaveBeenCalled();
      loggerError.mockRestore();
    });
  });

  describe('cancelSubscriptionImmediately', () => {
    const apiError = (code: string) => Object.assign(new Error(code), { api_error_code: code });

    it('cancels now, not at the end of the term', async () => {
      mockChargebee.subscription.cancelForItems.mockResolvedValue({});
      await cancelSubscriptionImmediately('sub_1');
      expect(mockChargebee.subscription.cancelForItems).toHaveBeenCalledWith('sub_1', { end_of_term: false });
    });

    it('treats a subscription Chargebee does not have as done', async () => {
      mockChargebee.subscription.cancelForItems.mockRejectedValue(apiError('resource_not_found'));
      await expect(cancelSubscriptionImmediately('sub_1')).resolves.toBeUndefined();
    });

    it('accepts invalid_state_for_request only when the subscription is really cancelled', async () => {
      mockChargebee.subscription.cancelForItems.mockRejectedValue(apiError('invalid_state_for_request'));
      mockChargebee.subscription.retrieve.mockResolvedValueOnce({ subscription: { status: 'cancelled' } });
      await expect(cancelSubscriptionImmediately('sub_1')).resolves.toBeUndefined();

      mockChargebee.subscription.retrieve.mockResolvedValueOnce({ subscription: { status: 'active' } });
      await expect(cancelSubscriptionImmediately('sub_1')).rejects.toThrow(/Failed to cancel subscription/);
    });

    it('throws on any other error', async () => {
      mockChargebee.subscription.cancelForItems.mockRejectedValue(apiError('api_error'));
      await expect(cancelSubscriptionImmediately('sub_1')).rejects.toThrow(/Failed to cancel subscription/);
    });
  });

  describe('syncSubscriptionFromWebhook', () => {
    it('ignores an event whose organization is deleted while it is being synced', async () => {
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(null);
      vi.mocked(subscriptionRepository.upsertForOrganization).mockRejectedValueOnce(
        Object.assign(new Error('Foreign key constraint violated'), { code: 'P2003' })
      );
      mockChargebee.itemPrice?.retrieve?.mockResolvedValue?.({ item_price: { item_id: 'free' } });
      await expect(
        syncSubscriptionFromWebhook({
          id: 'sub_1', customer_id: 'org_gone', status: 'cancelled',
          current_term_start: 1, current_term_end: 2,
          subscription_items: [{ item_type: 'plan', item_price_id: 'free-usd-monthly', item_id: 'free' }],
        })
      ).resolves.toBeUndefined();
      expect(subscriptionRepository.upsertForOrganization).toHaveBeenCalled();
    });

    it('ignores events for an organization that was deleted', async () => {
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(null);
      vi.mocked(organizationRepository.findUnique).mockResolvedValue(null);
      await syncSubscriptionFromWebhook({ id: 'sub_1', customer_id: 'org_gone', status: 'cancelled' });
      expect(subscriptionRepository.upsertForOrganization).not.toHaveBeenCalled();
    });

    it('should sync subscription with starter plan', async () => {
      const subscriptionData = {
        id: 'sub_123',
        customer_id: 'org_org-123',
        status: 'active',
        subscription_items: [
          {
            item_price_id: 'starter-usd-monthly',
          },
        ],
        current_term_start: 1704067200,
        current_term_end: 1706745600,
      };

      vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

      await syncSubscriptionFromWebhook(subscriptionData);

      expect(subscriptionRepository.upsertForOrganization).toHaveBeenCalledWith(
        'org-123',
        expect.objectContaining({
          planId: 'starter',
          status: 'active',
          viewsLimit: null,
          submissionsLimit: 10000,
          aiCreditsLimit: 2000,
        }),
        expect.objectContaining({
          aiCreditsLimit: 2000,
        })
      );
    });

    it('should sync subscription with advanced plan', async () => {
      const subscriptionData = {
        id: 'sub_456',
        customer_id: 'org_org-456',
        status: 'active',
        subscription_items: [
          {
            item_price_id: 'advanced-inr-yearly',
          },
        ],
        current_term_start: 1704067200,
        current_term_end: 1706745600,
      };

      vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

      await syncSubscriptionFromWebhook(subscriptionData);

      expect(subscriptionRepository.upsertForOrganization).toHaveBeenCalledWith(
        'org-456',
        expect.objectContaining({
          planId: 'advanced',
          viewsLimit: null,
          submissionsLimit: 100000,
          aiCreditsLimit: 20000,
        }),
        expect.objectContaining({
          aiCreditsLimit: 20000,
        })
      );
    });

    it('should map cancelled status correctly', async () => {
      const subscriptionData = {
        id: 'sub_789',
        customer_id: 'org_org-789',
        status: 'cancelled',
        subscription_items: [{ item_price_id: 'starter-usd-monthly' }],
        current_term_start: 1704067200,
        current_term_end: 1706745600,
      };

      vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

      await syncSubscriptionFromWebhook(subscriptionData);

      expect(subscriptionRepository.upsertForOrganization).toHaveBeenCalledWith(
        'org-789',
        expect.objectContaining({
          status: 'cancelled',
        }),
        expect.any(Object)
      );
    });

    it('keeps a non_renewing (scheduled cancellation) subscription active until term end', async () => {
      const subscriptionData = {
        id: 'sub_101',
        customer_id: 'org_org-101',
        status: 'non_renewing',
        subscription_items: [{ item_price_id: 'starter-usd-monthly' }],
        current_term_start: 1704067200,
        current_term_end: 1706745600,
      };

      vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

      await syncSubscriptionFromWebhook(subscriptionData);

      expect(subscriptionRepository.upsertForOrganization).toHaveBeenCalledWith(
        'org-101',
        expect.objectContaining({
          status: 'active',
        }),
        expect.any(Object)
      );
    });

    describe('past_due, ordering and forced status', () => {
      const base = {
        id: 'sub_pd',
        customer_id: 'org_org-pd',
        status: 'active',
        subscription_items: [{ item_price_id: 'starter-usd-monthly' }],
        current_term_start: 1704067200,
        current_term_end: 1706745600,
      };
      const existingRow = (extra: Record<string, unknown> = {}) =>
        ({
          chargebeeSubscriptionId: 'sub_pd',
          planId: 'starter',
          status: 'past_due',
          currentPeriodStart: new Date(1704067200 * 1000),
          ...extra,
        }) as any;
      const writtenStatus = () =>
        (vi.mocked(subscriptionRepository.upsertForOrganization).mock.calls[0][1] as any).status;

      beforeEach(() => {
        vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);
      });

      it('does not lift past_due on a generic sync while dues are outstanding', async () => {
        vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(existingRow());
        await syncSubscriptionFromWebhook({ ...base, due_invoices_count: 1 });
        expect(writtenStatus()).toBe('past_due');
      });

      it('does not lift past_due when Chargebee reports no due-invoice information', async () => {
        vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(existingRow());
        await syncSubscriptionFromWebhook(base);
        expect(writtenStatus()).toBe('past_due');
      });

      it('clears past_due on payment_succeeded', async () => {
        vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(existingRow());
        await syncSubscriptionFromWebhook(base, { clearPastDue: true });
        expect(writtenStatus()).toBe('active');
      });

      it('clears past_due when Chargebee reports no outstanding dues', async () => {
        vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(existingRow());
        await syncSubscriptionFromWebhook({ ...base, due_invoices_count: 0 });
        expect(writtenStatus()).toBe('active');
      });

      it('still lets a cancellation replace past_due', async () => {
        vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(existingRow());
        await syncSubscriptionFromWebhook({ ...base, status: 'cancelled' });
        expect(writtenStatus()).toBe('cancelled');
      });

      it('ignores an event older than the last applied one', async () => {
        vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(
          existingRow({ status: 'active', lastWebhookEventAt: new Date(2000 * 1000) })
        );
        await syncSubscriptionFromWebhook(base, { occurredAt: new Date(1000 * 1000) });
        expect(subscriptionRepository.upsertForOrganization).not.toHaveBeenCalled();
      });

      it('records occurredAt as the last applied event', async () => {
        vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(
          existingRow({ status: 'active', lastWebhookEventAt: new Date(1000 * 1000) })
        );
        const occurredAt = new Date(2000 * 1000);
        await syncSubscriptionFromWebhook(base, { occurredAt });
        expect(vi.mocked(subscriptionRepository.upsertForOrganization).mock.calls[0][1]).toMatchObject({
          lastWebhookEventAt: occurredAt,
        });
      });

      it('applies forceStatus (subscription_deleted)', async () => {
        vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(existingRow({ status: 'active' }));
        await syncSubscriptionFromWebhook(base, { forceStatus: 'cancelled' });
        expect(writtenStatus()).toBe('cancelled');
      });
    });

    it('should recognize the enterprise plan and preserve existing limits instead of overwriting from the catalog', async () => {
      vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

      const subscriptionData = {
        id: 'sub_ent_1',
        customer_id: 'org_org-ent',
        status: 'active',
        subscription_items: [{ item_id: 'enterprise', item_price_id: 'enterprise-usd-monthly' }],
        current_term_start: 1704067200,
        current_term_end: 1706745600,
      };

      await syncSubscriptionFromWebhook(subscriptionData);

      const [orgId, updateArg, createArg] = vi.mocked(subscriptionRepository.upsertForOrganization).mock.calls[0];
      expect(orgId).toBe('org-ent');
      expect(updateArg).toMatchObject({ planId: 'enterprise', status: 'active' });
      // The negotiated limits are admin-set — a webhook sync must never overwrite them.
      expect(updateArg).not.toHaveProperty('viewsLimit');
      expect(updateArg).not.toHaveProperty('submissionsLimit');
      expect(updateArg).not.toHaveProperty('emailsLimit');
      expect(updateArg).not.toHaveProperty('aiCreditsLimit');
      // The create branch (no existing row) has no limits to preserve — defaults to unlimited.
      expect(createArg).toMatchObject({
        viewsLimit: null,
        submissionsLimit: null,
        emailsLimit: null,
        aiCreditsLimit: null,
      });
    });

    it('should resolve any dynamic item_id as the planId (no hardcoded whitelist)', async () => {
      vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

      await syncSubscriptionFromWebhook({
        id: 'sub_dyn_1',
        customer_id: 'org_org-dyn',
        status: 'active',
        subscription_items: [{ item_id: 'pro-plus', item_price_id: 'pro-plus-usd-monthly' }],
        current_term_start: 1704067200,
        current_term_end: 1706745600,
      });

      expect(subscriptionRepository.upsertForOrganization).toHaveBeenCalledWith(
        'org-dyn',
        expect.objectContaining({ planId: 'pro-plus' }),
        expect.any(Object)
      );
    });

    it('should strip the -{currency}-{period} suffix from item_price_id for multi-word plan ids', async () => {
      vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

      await syncSubscriptionFromWebhook({
        id: 'sub_dyn_2',
        customer_id: 'org_org-dyn-2',
        status: 'active',
        subscription_items: [{ item_price_id: 'pro-plus-inr-yearly' }],
        current_term_start: 1704067200,
        current_term_end: 1706745600,
      });

      expect(subscriptionRepository.upsertForOrganization).toHaveBeenCalledWith(
        'org-dyn-2',
        expect.objectContaining({ planId: 'pro-plus' }),
        expect.any(Object)
      );
    });

    it('should recognize enterprise via item_price_id prefix when item_id is absent', async () => {
      vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

      const subscriptionData = {
        id: 'sub_ent_2',
        customer_id: 'org_org-ent-2',
        status: 'active',
        subscription_items: [{ item_price_id: 'enterprise-inr-yearly' }],
        current_term_start: 1704067200,
        current_term_end: 1706745600,
      };

      await syncSubscriptionFromWebhook(subscriptionData);

      expect(subscriptionRepository.upsertForOrganization).toHaveBeenCalledWith(
        'org-ent-2',
        expect.objectContaining({ planId: 'enterprise' }),
        expect.any(Object)
      );
    });

    it('should skip webhooks from the previous plan while an enterprise checkout is pending', async () => {
      // Pending deal: admin set enterprise, customer has not paid yet.
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValueOnce({
        organizationId: 'org-pending',
        planId: 'enterprise',
        status: 'past_due',
      } as any);
      vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

      // A renewal webhook from the org's OLD free subscription arrives.
      await syncSubscriptionFromWebhook({
        id: 'sub_old_free',
        customer_id: 'org_org-pending',
        status: 'active',
        subscription_items: [{ item_id: 'free', item_price_id: 'free-usd-monthly' }],
        current_term_start: 1704067200,
        current_term_end: 1706745600,
      });

      // It must not re-enable the org or clobber the staged enterprise deal.
      expect(subscriptionRepository.upsertForOrganization).not.toHaveBeenCalled();
    });

    it('should still process the enterprise webhook that completes a pending checkout', async () => {
      // No findUnique stub needed: the pending-deal guard only runs for
      // non-enterprise webhooks, and this one carries the enterprise item.
      vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

      await syncSubscriptionFromWebhook({
        id: 'sub_now_ent',
        customer_id: 'org_org-pending',
        status: 'active',
        subscription_items: [{ item_id: 'enterprise', item_price_id: 'enterprise-usd-monthly' }],
        current_term_start: 1704067200,
        current_term_end: 1706745600,
      });

      const [, updateArg, createArg] = vi.mocked(subscriptionRepository.upsertForOrganization).mock.calls[0];
      // Checkout completed: org activates, negotiated limits stay untouched.
      expect(updateArg).toMatchObject({ planId: 'enterprise', status: 'active' });
      expect(updateArg).not.toHaveProperty('viewsLimit');
      // A genuine enterprise-item webhook resolves any pending-payment flag —
      // the org owner's "complete payment" UI should stop showing after this.
      expect(updateArg).toMatchObject({ enterprisePendingActivation: false });
      expect(createArg).toMatchObject({ enterprisePendingActivation: false });
    });

    it('should NOT touch enterprisePendingActivation for a non-enterprise plan sync', async () => {
      vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

      await syncSubscriptionFromWebhook({
        id: 'sub_starter',
        customer_id: 'org_org-starter',
        status: 'active',
        subscription_items: [{ item_price_id: 'starter-usd-monthly' }],
        current_term_start: 1704067200,
        current_term_end: 1706745600,
      });

      const [, updateArg] = vi.mocked(subscriptionRepository.upsertForOrganization).mock.calls[0];
      expect(updateArg).not.toHaveProperty('enterprisePendingActivation');
    });

    it('should log and alert Sentry when an enterprise subscription item quantity is not 1', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

      await syncSubscriptionFromWebhook({
        id: 'sub_qty',
        customer_id: 'org_org-qty',
        status: 'active',
        subscription_items: [{ item_id: 'enterprise', item_price_id: 'enterprise-usd-monthly', quantity: 2 }],
        current_term_start: 1704067200,
        current_term_end: 1706745600,
      });

      // A payer changed quantity on the hosted checkout — the charge no longer
      // matches the negotiated price. We can't undo it here, but it must not
      // pass silently.
      expect(loggerError).toHaveBeenCalledWith(expect.stringContaining('quantity is 2'));
      expect(vi.mocked(Sentry.captureMessage)).toHaveBeenCalledWith(
        'Enterprise subscription quantity mismatch',
        expect.objectContaining({ extra: expect.objectContaining({ quantity: 2 }) })
      );
      loggerError.mockRestore();
    });

    it('should not alert when the enterprise subscription item quantity is 1', async () => {
      vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

      await syncSubscriptionFromWebhook({
        id: 'sub_qty_ok',
        customer_id: 'org_org-qty-ok',
        status: 'active',
        subscription_items: [{ item_id: 'enterprise', item_price_id: 'enterprise-usd-monthly', quantity: 1 }],
        current_term_start: 1704067200,
        current_term_end: 1706745600,
      });

      expect(vi.mocked(Sentry.captureMessage)).not.toHaveBeenCalled();
    });

    describe('events for a subscription other than the stored one', () => {
      const paidRow = {
        organizationId: 'org-123',
        chargebeeSubscriptionId: 'sub_paid',
        planId: 'starter',
        status: 'active',
      };
      const freeEvent = {
        id: 'sub_free',
        customer_id: 'org_org-123',
        status: 'active',
        subscription_items: [{ item_id: 'free', item_price_id: 'free-usd-monthly' }],
        current_term_start: 1704067200,
        current_term_end: 1706745600,
      };

      it('ignores a renewal of the leftover free subscription', async () => {
        vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(paidRow as any);

        await syncSubscriptionFromWebhook(freeEvent);

        expect(subscriptionRepository.upsertForOrganization).not.toHaveBeenCalled();
      });

      it('lets a creation event take over the stored subscription', async () => {
        vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(paidRow as any);
        vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

        await syncSubscriptionFromWebhook(freeEvent, { allowTakeover: true });

        expect(subscriptionRepository.upsertForOrganization).toHaveBeenCalledWith(
          'org-123',
          expect.objectContaining({ chargebeeSubscriptionId: 'sub_free' }),
          expect.any(Object)
        );
      });

      it('cancels the replaced free subscription when a new one takes over', async () => {
        vi.mocked(subscriptionRepository.findUnique).mockResolvedValue({
          ...paidRow,
          chargebeeSubscriptionId: 'sub_free_usd',
          planId: 'free',
        } as any);
        vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);
        mockChargebee.subscription.retrieve.mockResolvedValue({
          subscription: { subscription_items: [{ item_type: 'plan', item_id: 'free' }] },
        });
        mockChargebee.subscription.cancelForItems.mockResolvedValue({});

        await syncSubscriptionFromWebhook(
          {
            ...freeEvent,
            id: 'sub_starter_inr',
            subscription_items: [{ item_id: 'starter', item_price_id: 'starter-inr-monthly' }],
          },
          { allowTakeover: true }
        );

        expect(mockChargebee.subscription.cancelForItems).toHaveBeenCalledWith('sub_free_usd', {
          end_of_term: false,
        });
      });

      it('still syncs when cancelling the replaced free subscription fails', async () => {
        vi.mocked(subscriptionRepository.findUnique).mockResolvedValue({
          ...paidRow,
          chargebeeSubscriptionId: 'sub_free_usd',
          planId: 'free',
        } as any);
        vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);
        mockChargebee.subscription.retrieve.mockResolvedValue({
          subscription: { subscription_items: [{ item_type: 'plan', item_id: 'free' }] },
        });
        mockChargebee.subscription.cancelForItems.mockRejectedValue(
          Object.assign(new Error('boom'), { api_error_code: 'api_error' })
        );

        await expect(
          syncSubscriptionFromWebhook(
            {
              ...freeEvent,
              id: 'sub_starter_inr',
              subscription_items: [{ item_id: 'starter', item_price_id: 'starter-inr-monthly' }],
            },
            { allowTakeover: true }
          )
        ).resolves.toMatchObject({ previousPlanId: 'free', planId: 'starter', status: 'active' });
        expect(subscriptionRepository.upsertForOrganization).toHaveBeenCalled();
      });

      it('does not cancel the replaced subscription if it moved off the free plan', async () => {
        vi.mocked(subscriptionRepository.findUnique).mockResolvedValue({
          ...paidRow,
          chargebeeSubscriptionId: 'sub_free_usd',
          planId: 'free',
        } as any);
        vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);
        mockChargebee.subscription.retrieve.mockResolvedValue({
          subscription: { subscription_items: [{ item_type: 'plan', item_id: 'starter' }] },
        });

        await syncSubscriptionFromWebhook(
          {
            ...freeEvent,
            id: 'sub_starter_inr',
            subscription_items: [{ item_id: 'starter', item_price_id: 'starter-inr-monthly' }],
          },
          { allowTakeover: true }
        );

        expect(mockChargebee.subscription.cancelForItems).not.toHaveBeenCalled();
      });

      it('does not cancel anything when a paid subscription is replaced', async () => {
        vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(paidRow as any);
        vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

        await syncSubscriptionFromWebhook(freeEvent, { allowTakeover: true });

        expect(mockChargebee.subscription.cancelForItems).not.toHaveBeenCalled();
      });

      it('never lets a cancelled foreign subscription take over', async () => {
        vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(paidRow as any);

        await syncSubscriptionFromWebhook(
          { ...freeEvent, status: 'cancelled' },
          { allowTakeover: true }
        );

        expect(subscriptionRepository.upsertForOrganization).not.toHaveBeenCalled();
      });

      it('adopts a new subscription when the stored one is already cancelled locally', async () => {
        vi.mocked(subscriptionRepository.findUnique).mockResolvedValue({
          ...paidRow,
          status: 'cancelled',
        } as any);
        vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

        await syncSubscriptionFromWebhook(freeEvent);

        expect(subscriptionRepository.upsertForOrganization).toHaveBeenCalled();
      });

      it('adopts the first subscription when none is stored yet', async () => {
        vi.mocked(subscriptionRepository.findUnique).mockResolvedValue({
          ...paidRow,
          chargebeeSubscriptionId: null,
        } as any);
        vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

        await syncSubscriptionFromWebhook(freeEvent);

        expect(subscriptionRepository.upsertForOrganization).toHaveBeenCalled();
      });

      it('does not reset usage counters on a foreign renewal', async () => {
        vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(paidRow as any);

        await handleSubscriptionRenewal(freeEvent);

        expect(resetUsageCounters).not.toHaveBeenCalled();
      });
    });

    it('should handle sync errors', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      vi.mocked(subscriptionRepository.upsertForOrganization).mockRejectedValue(
        new Error('Database error')
      );

      await expect(
        syncSubscriptionFromWebhook({
          id: 'sub_123',
          customer_id: 'org_org-123',
          status: 'active',
          current_term_start: 1704067200,
          current_term_end: 1706745600,
        })
      ).rejects.toThrow('Database error');

      expect(loggerError).toHaveBeenCalled();
      loggerError.mockRestore();
    });
  });

  describe('syncFromHostedPage', () => {
    it('syncs Postgres immediately when the hosted page succeeded and belongs to the requesting org', async () => {
      mockChargebee.hostedPage.retrieve.mockResolvedValue({
        hosted_page: {
          id: 'hp_123',
          state: 'succeeded',
          content: {
            subscription: {
              id: 'sub_123',
              customer_id: 'org_org-123',
              status: 'active',
              subscription_items: [{ item_price_id: 'starter-usd-monthly' }],
              current_term_start: 1704067200,
              current_term_end: 1706745600,
            },
          },
        },
      });
      mockChargebee.subscription.retrieve.mockResolvedValue({
        subscription: {
          id: 'sub_123',
          customer_id: 'org_org-123',
          status: 'active',
          subscription_items: [{ item_price_id: 'starter-usd-monthly' }],
          current_term_start: 1704067200,
          current_term_end: 1706745600,
        },
      });
      mockChargebee.hostedPage.acknowledge.mockResolvedValue({});
      vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

      const result = await syncFromHostedPage('hp_123', 'org-123');

      expect(result).toEqual({ synced: true, state: 'succeeded' });
      expect(mockChargebee.hostedPage.retrieve).toHaveBeenCalledWith('hp_123');
      expect(mockChargebee.subscription.retrieve).toHaveBeenCalledWith('sub_123');
      expect(mockChargebee.hostedPage.acknowledge).toHaveBeenCalledWith('hp_123');
      expect(subscriptionRepository.upsertForOrganization).toHaveBeenCalledWith(
        'org-123',
        expect.objectContaining({ planId: 'starter', status: 'active' }),
        expect.any(Object)
      );
    });

    it('reports a subscription that already ended as a cancellation, not a plan change', async () => {
      const live = {
        id: 'sub_123',
        customer_id: 'org_org-123',
        status: 'cancelled',
        subscription_items: [{ item_type: 'plan', item_id: 'starter', item_price_id: 'starter-usd-monthly' }],
        current_term_start: 1704067200,
        current_term_end: 1706745600,
      };
      mockChargebee.hostedPage.retrieve.mockResolvedValue({
        hosted_page: { id: 'hp_123', state: 'succeeded', content: { subscription: live } },
      });
      mockChargebee.subscription.retrieve.mockResolvedValue({ subscription: live });
      mockChargebee.hostedPage.acknowledge.mockResolvedValue({});
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue({
        organizationId: 'org-123',
        chargebeeSubscriptionId: 'sub_123',
        planId: 'starter',
        status: 'active',
      } as any);
      vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

      await syncFromHostedPage('hp_123', 'org-123');

      expect(trackServerEvent).toHaveBeenCalledWith(
        'subscription_cancelled',
        expect.objectContaining({
          properties: expect.objectContaining({ cancel_type: 'ended', chargebee_event: 'checkout_redirect_sync' }),
        })
      );
    });

    it('syncs the live subscription, not the stale hosted-page snapshot', async () => {
      mockChargebee.hostedPage.retrieve.mockResolvedValue({
        hosted_page: {
          id: 'hp_123',
          state: 'succeeded',
          content: {
            subscription: {
              id: 'sub_123',
              customer_id: 'org_org-123',
              status: 'active',
              subscription_items: [{ item_price_id: 'advanced-usd-monthly' }],
              current_term_start: 1704067200,
              current_term_end: 1706745600,
            },
          },
        },
      });
      mockChargebee.subscription.retrieve.mockResolvedValue({
        subscription: {
          id: 'sub_123',
          customer_id: 'org_org-123',
          status: 'cancelled',
          subscription_items: [{ item_price_id: 'starter-usd-monthly' }],
          current_term_start: 1709000000,
          current_term_end: 1711000000,
        },
      });
      mockChargebee.hostedPage.acknowledge.mockResolvedValue({});
      vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

      await syncFromHostedPage('hp_123', 'org-123');

      expect(subscriptionRepository.upsertForOrganization).toHaveBeenCalledWith(
        'org-123',
        expect.objectContaining({ planId: 'starter', status: 'cancelled' }),
        expect.any(Object)
      );
    });

    it('refuses to sync when the live subscription belongs to a different customer', async () => {
      const loggerWarn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
      mockChargebee.hostedPage.retrieve.mockResolvedValue({
        hosted_page: {
          id: 'hp_123',
          state: 'succeeded',
          content: { subscription: { id: 'sub_123', customer_id: 'org_org-123' } },
        },
      });
      mockChargebee.subscription.retrieve.mockResolvedValue({
        subscription: { id: 'sub_123', customer_id: 'org_other', status: 'active' },
      });

      const result = await syncFromHostedPage('hp_123', 'org-123');

      expect(result).toEqual({ synced: false, state: 'succeeded' });
      expect(subscriptionRepository.upsertForOrganization).not.toHaveBeenCalled();
      expect(mockChargebee.hostedPage.acknowledge).not.toHaveBeenCalled();
      loggerWarn.mockRestore();
    });

    it('still reports synced when acknowledging the hosted page fails', async () => {
      const loggerWarn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
      mockChargebee.hostedPage.retrieve.mockResolvedValue({
        hosted_page: {
          id: 'hp_123',
          state: 'succeeded',
          content: { subscription: { id: 'sub_123', customer_id: 'org_org-123' } },
        },
      });
      mockChargebee.subscription.retrieve.mockResolvedValue({
        subscription: {
          id: 'sub_123',
          customer_id: 'org_org-123',
          status: 'active',
          subscription_items: [{ item_price_id: 'starter-usd-monthly' }],
          current_term_start: 1704067200,
          current_term_end: 1706745600,
        },
      });
      mockChargebee.hostedPage.acknowledge.mockRejectedValue(new Error('boom'));
      vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);

      const result = await syncFromHostedPage('hp_123', 'org-123');

      expect(result.synced).toBe(true);
      loggerWarn.mockRestore();
    });

    it('does not sync when the hosted page has not succeeded yet', async () => {
      mockChargebee.hostedPage.retrieve.mockResolvedValue({
        hosted_page: { id: 'hp_123', state: 'created', content: {} },
      });

      const result = await syncFromHostedPage('hp_123', 'org-123');

      expect(result).toEqual({ synced: false, state: 'created' });
      expect(subscriptionRepository.upsertForOrganization).not.toHaveBeenCalled();
    });

    it('refuses to sync when the hosted page belongs to a different organization', async () => {
      const loggerWarn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
      mockChargebee.hostedPage.retrieve.mockResolvedValue({
        hosted_page: {
          id: 'hp_123',
          state: 'succeeded',
          content: {
            subscription: {
              id: 'sub_123',
              customer_id: 'org_some-other-org',
              status: 'active',
              subscription_items: [{ item_price_id: 'starter-usd-monthly' }],
              current_term_start: 1704067200,
              current_term_end: 1706745600,
            },
          },
        },
      });

      const result = await syncFromHostedPage('hp_123', 'org-123');

      expect(result).toEqual({ synced: false, state: 'succeeded' });
      expect(subscriptionRepository.upsertForOrganization).not.toHaveBeenCalled();
      expect(loggerWarn).toHaveBeenCalled();
      loggerWarn.mockRestore();
    });

    it('does not sync when a succeeded hosted page has no subscription content', async () => {
      mockChargebee.hostedPage.retrieve.mockResolvedValue({
        hosted_page: { id: 'hp_123', state: 'succeeded', content: {} },
      });

      const result = await syncFromHostedPage('hp_123', 'org-123');

      expect(result).toEqual({ synced: false, state: 'succeeded' });
      expect(subscriptionRepository.upsertForOrganization).not.toHaveBeenCalled();
    });
  });

  describe('handleSubscriptionRenewal', () => {
    const subscriptionData = {
      customer_id: 'org_org-123',
      current_term_start: 1704067200,
      current_term_end: 1706745600,
    };
    const storedRow = (periodStartSec: number, extra: Record<string, unknown> = {}) =>
      ({ currentPeriodStart: new Date(periodStartSec * 1000), ...extra }) as any;

    beforeEach(() => {
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(storedRow(1701388800));
    });

    it('should reset usage counters on renewal', async () => {
      vi.mocked(resetUsageCounters).mockResolvedValue(undefined);

      await handleSubscriptionRenewal(subscriptionData);

      expect(resetUsageCounters).toHaveBeenCalledWith(
        'org-123',
        new Date(1704067200 * 1000),
        new Date(1706745600 * 1000)
      );
    });

    it('keeps usage when the renewal does not advance the stored billing period (duplicate/late event)', async () => {
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(storedRow(1704067200));

      await handleSubscriptionRenewal(subscriptionData);

      expect(resetUsageCounters).not.toHaveBeenCalled();
    });

    it('ignores a renewal older than the last applied event', async () => {
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(
        storedRow(1701388800, { lastWebhookEventAt: new Date(2000 * 1000) })
      );

      await handleSubscriptionRenewal(subscriptionData, { occurredAt: new Date(1000 * 1000) });

      expect(resetUsageCounters).not.toHaveBeenCalled();
    });

    it('does nothing when no subscription row exists yet (the sync creates it)', async () => {
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(null);

      await handleSubscriptionRenewal(subscriptionData);

      expect(resetUsageCounters).not.toHaveBeenCalled();
    });

    it('should invalidate the AI budget cache on renewal, so a mid-cycle upgrade limit or new-period reset is not masked by a stale cached result', async () => {
      vi.mocked(resetUsageCounters).mockResolvedValue(undefined);

      await handleSubscriptionRenewal(subscriptionData);

      expect(invalidateAIBudgetCache).toHaveBeenCalledWith('org-123');
    });

    it('should handle renewal errors', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      vi.mocked(resetUsageCounters).mockRejectedValue(new Error('Reset failed'));

      await expect(handleSubscriptionRenewal(subscriptionData)).rejects.toThrow('Reset failed');

      expect(loggerError).toHaveBeenCalled();
      loggerError.mockRestore();
    });
  });

  describe('getAvailablePlans', () => {
    // Track the base time for each test
    let testStartTime = 0;

    beforeEach(() => {
      // Each test starts 10 minutes after the previous one to ensure cache expiry
      testStartTime += 10 * 60 * 1000;
      vi.setSystemTime(new Date(testStartTime));
    });

    it('should fetch plans from Chargebee API', async () => {

      mockChargebee.itemPrice.list.mockResolvedValue({
        list: [
          {
            item_price: {
              id: 'starter-usd-monthly',
              item_id: 'starter-plan',
              item_type: 'plan',
              price: 600,
              currency_code: 'USD',
              period_unit: 'month',
            },
          },
        ],
        next_offset: undefined,
      });

      mockChargebee.entitlement.list.mockResolvedValue({
        list: [
          {
            entitlement: {
              entity_id: 'starter-usd-monthly',
              feature_id: 'form_views',
              value: 'unlimited',
            },
          },
          {
            entitlement: {
              entity_id: 'starter-usd-monthly',
              feature_id: 'form_submissions',
              value: '10000',
            },
          },
        ],
        next_offset: undefined,
      });

      mockChargebee.item.retrieve.mockResolvedValue({
        item: {
          id: 'starter-plan',
          name: 'Starter Plan',
          external_name: 'starter',
          description: 'For growing teams',
        },
      });

      const result = await getAvailablePlans();

      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({
        id: 'starter',
        name: 'Starter Plan',
        description: 'For growing teams',
      });
      expect(result[0].prices[0]).toMatchObject({
        amount: 6,
        currency: 'USD',
        period: 'month',
      });
      expect(result[0].features).toMatchObject({
        views: null,
        submissions: 10000,
      });
    });

    it('should treat capital-U "Unlimited" as unlimited (null)', async () => {
      mockChargebee.itemPrice.list.mockResolvedValue({
        list: [
          {
            item_price: {
              id: 'advanced-usd-monthly',
              item_id: 'advanced-plan',
              item_type: 'plan',
              price: 1500,
              currency_code: 'USD',
              period_unit: 'month',
            },
          },
        ],
        next_offset: undefined,
      });

      mockChargebee.entitlement.list.mockResolvedValue({
        list: [
          {
            entitlement: {
              entity_id: 'advanced-usd-monthly',
              feature_id: 'form_views',
              value: 'Unlimited',
            },
          },
          {
            entitlement: {
              entity_id: 'advanced-usd-monthly',
              feature_id: 'form_submissions',
              value: '100000',
            },
          },
        ],
        next_offset: undefined,
      });

      mockChargebee.item.retrieve.mockResolvedValue({
        item: {
          id: 'advanced-plan',
          name: 'Advanced Plan',
          external_name: 'advanced',
          description: 'For enterprises',
        },
      });

      const result = await getAvailablePlans();

      expect(result[0].features).toMatchObject({
        views: null,
        submissions: 100000,
      });
    });

    it('should map ai_credits entitlement to aiCredits, and default to null when absent', async () => {
      mockChargebee.itemPrice.list.mockResolvedValue({
        list: [
          {
            item_price: {
              id: 'starter-usd-monthly',
              item_id: 'starter-plan',
              item_type: 'plan',
              price: 600,
              currency_code: 'USD',
              period_unit: 'month',
            },
          },
          {
            item_price: {
              id: 'advanced-usd-monthly',
              item_id: 'advanced-plan',
              item_type: 'plan',
              price: 1500,
              currency_code: 'USD',
              period_unit: 'month',
            },
          },
        ],
        next_offset: undefined,
      });

      mockChargebee.entitlement.list.mockResolvedValue({
        list: [
          {
            entitlement: {
              entity_id: 'starter-usd-monthly',
              feature_id: 'form_views',
              value: 'unlimited',
            },
          },
          {
            entitlement: {
              entity_id: 'starter-usd-monthly',
              feature_id: 'form_submissions',
              value: '10000',
            },
          },
          {
            entitlement: {
              entity_id: 'starter-usd-monthly',
              feature_id: 'ai_credits',
              value: '2000',
            },
          },
          // advanced-usd-monthly has no ai_credits entitlement at all
          {
            entitlement: {
              entity_id: 'advanced-usd-monthly',
              feature_id: 'form_views',
              value: 'unlimited',
            },
          },
        ],
        next_offset: undefined,
      });

      mockChargebee.item.retrieve.mockImplementation(async (id: string) => {
        if (id === 'starter-plan') {
          return { item: { id: 'starter-plan', name: 'Starter Plan', external_name: 'starter' } };
        }
        return { item: { id: 'advanced-plan', name: 'Advanced Plan', external_name: 'advanced' } };
      });

      const result = await getAvailablePlans();

      const starter = result.find((p: any) => p.id === 'starter');
      const advanced = result.find((p: any) => p.id === 'advanced');

      expect(starter.features).toMatchObject({ aiCredits: 2000 });
      expect(advanced.features).toMatchObject({ aiCredits: null });
    });

    it('should handle pagination for item prices', async () => {
      mockChargebee.itemPrice.list
        .mockResolvedValueOnce({
          list: [
            {
              item_price: {
                id: 'plan1-usd-monthly',
                item_id: 'plan1',
                item_type: 'plan',
                price: 1000,
                currency_code: 'USD',
                period_unit: 'month',
              },
            },
          ],
          next_offset: 'offset1',
        })
        .mockResolvedValueOnce({
          list: [
            {
              item_price: {
                id: 'plan2-usd-monthly',
                item_id: 'plan2',
                item_type: 'plan',
                price: 2000,
                currency_code: 'USD',
                period_unit: 'month',
              },
            },
          ],
          next_offset: undefined,
        });

      mockChargebee.entitlement.list.mockResolvedValue({ list: [], next_offset: undefined });
      mockChargebee.item.retrieve
        .mockResolvedValueOnce({
          item: { id: 'plan1', name: 'Plan 1', external_name: 'plan1' },
        })
        .mockResolvedValueOnce({
          item: { id: 'plan2', name: 'Plan 2', external_name: 'plan2' },
        });

      await getAvailablePlans();

      expect(mockChargebee.itemPrice.list).toHaveBeenCalledTimes(2);
    });

    it('should return cached plans within cache duration', async () => {
      // First call - needs all three API methods mocked
      mockChargebee.itemPrice.list.mockResolvedValue({ list: [], next_offset: undefined });
      mockChargebee.entitlement.list.mockResolvedValue({ list: [], next_offset: undefined });
      // No item.retrieve calls needed since list is empty

      // First call - hits API
      await getAvailablePlans();
      expect(mockChargebee.itemPrice.list).toHaveBeenCalledTimes(1);
      expect(mockChargebee.entitlement.list).toHaveBeenCalledTimes(1);

      // Advance time by 1 minute (still within 5 minute cache duration)
      vi.advanceTimersByTime(60 * 1000);

      // Second call - should use cache (no API calls)
      mockChargebee.itemPrice.list.mockClear();
      mockChargebee.entitlement.list.mockClear();
      await getAvailablePlans();
      expect(mockChargebee.itemPrice.list).not.toHaveBeenCalled();
      expect(mockChargebee.entitlement.list).not.toHaveBeenCalled();
    });

    it('throws when Chargebee fails and nothing is cached (no hardcoded catalog)', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      mockChargebee.itemPrice.list.mockRejectedValue(new Error('API error'));

      await expect(getAvailablePlans()).rejects.toThrow('API error');
      expect(loggerError).toHaveBeenCalled();
      loggerError.mockRestore();
    });

    it('serves the last good (stale) plans when Chargebee fails after the cache expires', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      const loggerWarn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
      const fresh = await getAvailablePlans();
      expect(fresh.length).toBeGreaterThan(0);

      vi.setSystemTime(new Date('2024-01-01T01:00:00.000Z')); // past the 5-minute TTL
      mockChargebee.itemPrice.list.mockRejectedValue(new Error('API error'));

      await expect(getAvailablePlans()).resolves.toEqual(fresh);
      expect(loggerWarn).toHaveBeenCalledWith(
        '[Chargebee Service] Serving stale plans cache after Chargebee error'
      );
      loggerError.mockRestore();
      loggerWarn.mockRestore();
    });

    it('does not guess limits: sync aborts when the plan is not in Chargebee', async () => {
      await expect(
        syncSubscriptionFromWebhook({
          id: 'sub_unknown',
          customer_id: 'org_org-unknown',
          status: 'active',
          subscription_items: [{ item_id: 'ghost-plan', item_price_id: 'ghost-plan-usd-monthly' }],
          current_term_start: 1704067200,
          current_term_end: 1706745600,
        })
      ).rejects.toThrow(/unavailable from Chargebee/);
      expect(subscriptionRepository.upsertForOrganization).not.toHaveBeenCalled();
    });

    it('adds add-on capacity (unit grant × quantity) on top of the plan limits', async () => {
      vi.mocked(subscriptionRepository.upsertForOrganization).mockResolvedValue({} as any);
      const base = await mockChargebee.entitlement.list();
      mockChargebee.entitlement.list.mockImplementation(async (params: any) => {
        if (params?.entity_id?.is === 'extra-submissions-usd-monthly') {
          return {
            list: [
              { entitlement: { entity_id: 'extra-submissions-usd-monthly', feature_id: 'form_submissions', value: '10000' } },
            ],
          };
        }
        return base;
      });

      await syncSubscriptionFromWebhook({
        id: 'sub_addon',
        customer_id: 'org_org-addon',
        status: 'active',
        subscription_items: [
          { item_id: 'starter', item_type: 'plan', item_price_id: 'starter-usd-monthly' },
          { item_id: 'extra-submissions', item_type: 'addon', item_price_id: 'extra-submissions-usd-monthly', quantity: 3 },
        ],
        current_term_start: 1704067200,
        current_term_end: 1706745600,
      });

      expect(subscriptionRepository.upsertForOrganization).toHaveBeenCalledWith(
        'org-addon',
        expect.objectContaining({
          planId: 'starter',
          submissionsLimit: 40000, // 10,000 plan + 3 × 10,000 add-on
          viewsLimit: null, // unlimited stays unlimited
        }),
        expect.any(Object)
      );
    });

    it('should skip non-plan items', async () => {
      mockChargebee.itemPrice.list.mockResolvedValue({
        list: [
          {
            item_price: {
              id: 'addon1',
              item_id: 'addon-item',
              item_type: 'addon',
              price: 500,
              currency_code: 'USD',
              period_unit: 'month',
            },
          },
          {
            item_price: {
              id: 'charge1',
              item_id: 'charge-item',
              item_type: 'charge',
              price: 100,
              currency_code: 'USD',
              period_unit: 'month',
            },
          },
        ],
        next_offset: undefined,
      });

      mockChargebee.entitlement.list.mockResolvedValue({ list: [], next_offset: undefined });
      // item.retrieve should NOT be called since items are filtered out

      const result = await getAvailablePlans();

      expect(result).toEqual([]);
      expect(mockChargebee.item.retrieve).not.toHaveBeenCalled();
    });

    it('should exclude the enterprise item so it never reaches the public Pricing page', async () => {
      mockChargebee.itemPrice.list.mockResolvedValue({
        list: [
          {
            item_price: {
              id: 'enterprise-usd-monthly',
              item_id: 'enterprise',
              item_type: 'plan',
              price: 0,
              currency_code: 'USD',
              period_unit: 'month',
            },
          },
        ],
        next_offset: undefined,
      });
      mockChargebee.entitlement.list.mockResolvedValue({ list: [], next_offset: undefined });

      const result = await getAvailablePlans();

      expect(result).toEqual([]);
      expect(mockChargebee.item.retrieve).not.toHaveBeenCalled();
    });

    it('should exclude plans hidden from the pricing page (enabled_for_checkout false) and archived plans', async () => {
      mockChargebee.itemPrice.list.mockResolvedValue({
        list: [
          {
            item_price: {
              id: 'hidden-usd-monthly',
              item_id: 'hidden',
              item_type: 'plan',
              price: 900,
              currency_code: 'USD',
              period_unit: 'month',
              status: 'active',
            },
          },
          {
            item_price: {
              id: 'retired-usd-monthly',
              item_id: 'retired',
              item_type: 'plan',
              price: 500,
              currency_code: 'USD',
              period_unit: 'month',
              status: 'active',
            },
          },
        ],
        next_offset: undefined,
      });
      mockChargebee.entitlement.list.mockResolvedValue({ list: [], next_offset: undefined });
      mockChargebee.item.retrieve.mockImplementation(async (id: string) => {
        if (id === 'hidden') {
          return { item: { id: 'hidden', name: 'Hidden Plan', enabled_for_checkout: false, status: 'active' } };
        }
        return { item: { id: 'retired', name: 'Retired Plan', enabled_for_checkout: true, status: 'archived' } };
      });

      const result = await getAvailablePlans();

      expect(result).toEqual([]);
    });

    it('should skip archived item prices while keeping the plan\'s active prices', async () => {
      mockChargebee.itemPrice.list.mockResolvedValue({
        list: [
          {
            item_price: {
              id: 'starter-usd-monthly',
              item_id: 'starter-plan',
              item_type: 'plan',
              price: 600,
              currency_code: 'USD',
              period_unit: 'month',
              status: 'active',
            },
          },
          {
            item_price: {
              id: 'starter-inr-monthly',
              item_id: 'starter-plan',
              item_type: 'plan',
              price: 48900,
              currency_code: 'INR',
              period_unit: 'month',
              status: 'archived',
            },
          },
        ],
        next_offset: undefined,
      });
      mockChargebee.entitlement.list.mockResolvedValue({ list: [], next_offset: undefined });
      mockChargebee.item.retrieve.mockResolvedValue({
        item: { id: 'starter-plan', name: 'Starter Plan', external_name: 'starter', enabled_for_checkout: true },
      });

      const result = await getAvailablePlans();

      expect(result).toHaveLength(1);
      expect(result[0].prices).toHaveLength(1);
      expect(result[0].prices[0].id).toBe('starter-usd-monthly');
    });
  });

  describe('setEnterpriseSubscription', () => {
    const baseParams = {
      currency: 'USD' as const,
      period: 'monthly' as const,
      priceInSmallestUnit: 250000,
      viewsLimit: null,
      submissionsLimit: 50000,
      emailsLimit: null,
      aiCreditsLimit: null,
    };

    it('creates a hosted checkout for a paid deal and disables the org until payment (past_due)', async () => {
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue({
        organizationId: 'org-ent',
        chargebeeSubscriptionId: 'chargebee_sub_ent',
        currentPeriodStart: new Date('2026-01-01'),
        currentPeriodEnd: new Date('2026-02-01'),
      } as any);
      mockChargebee.hostedPage.checkoutExistingForItems.mockResolvedValue({
        hosted_page: { url: 'https://test-site.chargebee.com/pages/v4/checkout123' },
      });
      vi.mocked(subscriptionRepository.update).mockResolvedValue({} as any);

      const result = await setEnterpriseSubscription('org-ent', baseParams);

      expect(result).toEqual({ checkoutUrl: 'https://test-site.chargebee.com/pages/v4/checkout123' });
      // Quantity lock on the shared enterprise item price — a payer must not
      // be able to multiply the negotiated price by editing quantity.
      expect(mockChargebee.itemPrice.update).toHaveBeenCalledWith(
        'enterprise-usd-monthly',
        expect.objectContaining({ metadata: { quantity_meta: { type: 'fixed', values: [1] } } })
      );
      expect(mockChargebee.hostedPage.checkoutExistingForItems).toHaveBeenCalledWith(
        expect.objectContaining({
          // auto_collection 'on' so the card saved at checkout auto-charges renewals
          subscription: { id: 'chargebee_sub_ent', auto_collection: 'on' },
          subscription_items: [
            { item_price_id: 'enterprise-usd-monthly', unit_price: 250000, quantity: 1 },
          ],
          replace_items_list: true,
        })
      );
      // The Chargebee subscription itself must NOT be switched until the customer pays.
      expect(mockChargebee.subscription.updateForItems).not.toHaveBeenCalled();
      // Locally the org is blocked (past_due) with the negotiated limits pre-staged.
      // enterprisePendingActivation lets the org owner regenerate this checkout
      // themselves later (getEnterpriseCheckoutUrl) without the admin resending it.
      expect(subscriptionRepository.update).toHaveBeenCalledWith({
        where: { organizationId: 'org-ent' },
        data: {
          planId: 'enterprise',
          status: 'past_due',
          viewsLimit: null,
          submissionsLimit: 50000,
          emailsLimit: null,
          aiCreditsLimit: null,
          enterpriseCurrency: 'USD',
          enterprisePeriod: 'monthly',
          enterprisePriceInSmallestUnit: 250000,
          enterprisePendingActivation: true,
        },
      });
    });

    it('activates a $0 deal immediately via updateForItems with no checkout', async () => {
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue({
        organizationId: 'org-ent-0',
        chargebeeSubscriptionId: 'chargebee_sub_ent_0',
        currentPeriodStart: new Date('2026-01-01'),
        currentPeriodEnd: new Date('2026-02-01'),
      } as any);
      mockChargebee.subscription.updateForItems.mockResolvedValue({ subscription: {} });
      vi.mocked(subscriptionRepository.update).mockResolvedValue({} as any);

      const result = await setEnterpriseSubscription('org-ent-0', { ...baseParams, priceInSmallestUnit: 0 });

      expect(result).toEqual({ checkoutUrl: null });
      expect(mockChargebee.hostedPage.checkoutExistingForItems).not.toHaveBeenCalled();
      expect(mockChargebee.subscription.updateForItems).toHaveBeenCalledWith(
        'chargebee_sub_ent_0',
        expect.objectContaining({
          // Chargebee rejects subscription items without an explicit quantity
          subscription_items: [
            { item_price_id: 'enterprise-usd-monthly', unit_price: 0, quantity: 1 },
          ],
          replace_items_list: true,
          auto_collection: 'off',
        })
      );
      expect(subscriptionRepository.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ planId: 'enterprise', status: 'active' }),
        })
      );
    });

    it('throws and never touches Postgres if the org has no Chargebee subscription', async () => {
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue({
        organizationId: 'org-no-sub',
        chargebeeSubscriptionId: null,
      } as any);

      await expect(setEnterpriseSubscription('org-no-sub', baseParams)).rejects.toThrow(
        'Organization has no Chargebee subscription to convert to enterprise'
      );

      expect(mockChargebee.hostedPage.checkoutExistingForItems).not.toHaveBeenCalled();
      expect(subscriptionRepository.update).not.toHaveBeenCalled();
    });

    it('does not update Postgres if creating the checkout page fails', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue({
        organizationId: 'org-ent-fail',
        chargebeeSubscriptionId: 'chargebee_sub_ent_fail',
        currentPeriodStart: new Date('2026-01-01'),
        currentPeriodEnd: new Date('2026-02-01'),
      } as any);
      mockChargebee.hostedPage.checkoutExistingForItems.mockRejectedValue(new Error('Chargebee down'));

      await expect(setEnterpriseSubscription('org-ent-fail', baseParams)).rejects.toThrow(
        'Failed to create enterprise checkout page: Chargebee down'
      );

      expect(subscriptionRepository.update).not.toHaveBeenCalled();
      loggerError.mockRestore();
    });

    it('fails closed when the quantity lock cannot be applied — no checkout, no Postgres update', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue({
        organizationId: 'org-ent-lock-fail',
        chargebeeSubscriptionId: 'chargebee_sub_ent_lock_fail',
        currentPeriodStart: new Date('2026-01-01'),
        currentPeriodEnd: new Date('2026-02-01'),
      } as any);
      mockChargebee.itemPrice.update.mockRejectedValue(new Error('api_key has no write access'));

      // A checkout page with an unlockable quantity selector could let a payer
      // change the charged amount — abort instead.
      await expect(setEnterpriseSubscription('org-ent-lock-fail', baseParams)).rejects.toThrow(
        'Failed to lock checkout quantity'
      );

      expect(mockChargebee.hostedPage.checkoutExistingForItems).not.toHaveBeenCalled();
      expect(subscriptionRepository.update).not.toHaveBeenCalled();
      loggerError.mockRestore();
    });

    it('does not update Postgres if the $0 Chargebee call fails', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue({
        organizationId: 'org-ent-0-fail',
        chargebeeSubscriptionId: 'chargebee_sub_ent_0_fail',
        currentPeriodStart: new Date('2026-01-01'),
        currentPeriodEnd: new Date('2026-02-01'),
      } as any);
      mockChargebee.subscription.updateForItems.mockRejectedValue(new Error('Chargebee down'));

      await expect(
        setEnterpriseSubscription('org-ent-0-fail', { ...baseParams, priceInSmallestUnit: 0 })
      ).rejects.toThrow('Failed to update Chargebee subscription: Chargebee down');

      expect(subscriptionRepository.update).not.toHaveBeenCalled();
      loggerError.mockRestore();
    });
  });

  describe('getEnterpriseCheckoutUrl', () => {
    it('regenerates a fresh checkout page from the stored deal terms', async () => {
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue({
        organizationId: 'org-ent-resume',
        planId: 'enterprise',
        status: 'past_due',
        chargebeeSubscriptionId: 'chargebee_sub_ent_resume',
        enterprisePendingActivation: true,
        enterpriseCurrency: 'USD',
        enterprisePeriod: 'monthly',
        enterprisePriceInSmallestUnit: 250000,
      } as any);
      mockChargebee.hostedPage.checkoutExistingForItems.mockResolvedValue({
        hosted_page: { url: 'https://test-site.chargebee.com/pages/v4/resume123', id: 'page_resume123' },
      });

      const result = await getEnterpriseCheckoutUrl('org-ent-resume');

      expect(result).toEqual({
        url: 'https://test-site.chargebee.com/pages/v4/resume123',
        hostedPageId: 'page_resume123',
      });
      // Quantity lock is attempted before generating the page (best-effort).
      expect(mockChargebee.itemPrice.update).toHaveBeenCalledWith(
        'enterprise-usd-monthly',
        expect.objectContaining({ metadata: { quantity_meta: { type: 'fixed', values: [1] } } })
      );
      expect(mockChargebee.hostedPage.checkoutExistingForItems).toHaveBeenCalledWith(
        expect.objectContaining({
          subscription: { id: 'chargebee_sub_ent_resume', auto_collection: 'on' },
          subscription_items: [
            { item_price_id: 'enterprise-usd-monthly', unit_price: 250000, quantity: 1 },
          ],
        })
      );
      // Never touches Postgres — this only regenerates the Chargebee-side page.
      expect(subscriptionRepository.update).not.toHaveBeenCalled();
    });

    it('rejects when there is no pending enterprise payment for the org', async () => {
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue({
        organizationId: 'org-active',
        planId: 'enterprise',
        status: 'active',
        enterprisePendingActivation: false,
      } as any);

      await expect(getEnterpriseCheckoutUrl('org-active')).rejects.toThrow(
        'No pending enterprise payment for this organization'
      );
      expect(mockChargebee.hostedPage.checkoutExistingForItems).not.toHaveBeenCalled();
    });

    it('rejects for a non-enterprise plan even if somehow past_due', async () => {
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue({
        organizationId: 'org-starter-past-due',
        planId: 'starter',
        status: 'past_due',
        enterprisePendingActivation: false,
      } as any);

      await expect(getEnterpriseCheckoutUrl('org-starter-past-due')).rejects.toThrow(
        'No pending enterprise payment for this organization'
      );
    });

    it('rejects when the negotiated deal terms are missing', async () => {
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue({
        organizationId: 'org-ent-missing-terms',
        planId: 'enterprise',
        status: 'past_due',
        chargebeeSubscriptionId: 'chargebee_sub_missing',
        enterprisePendingActivation: true,
        enterpriseCurrency: null,
        enterprisePeriod: null,
        enterprisePriceInSmallestUnit: null,
      } as any);

      await expect(getEnterpriseCheckoutUrl('org-ent-missing-terms')).rejects.toThrow(
        'Enterprise deal terms are missing'
      );
    });

    it('rejects when no subscription exists for the organization', async () => {
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue(null);

      await expect(getEnterpriseCheckoutUrl('org-none')).rejects.toThrow(
        'No subscription found for organization org-none'
      );
    });
  });

  // Mocks the full catalog reads used by getAdminPlanCatalog: two catalog plans
  // (free + starter, starter with USD monthly and INR yearly prices) plus the
  // admin-only enterprise item.
  const setupCatalogMocks = () => {
    mockChargebee.item.list.mockResolvedValue({
      list: [
        { item: { id: 'free', name: 'Free Plan', description: '', status: 'active', enabled_for_checkout: true } },
        { item: { id: 'starter', name: 'Starter Plan', description: 'For growing teams', status: 'active', enabled_for_checkout: true } },
        { item: { id: 'enterprise', name: 'Enterprise', description: '', status: 'active', enabled_for_checkout: false } },
      ],
      next_offset: undefined,
    });
    mockChargebee.itemPrice.list.mockResolvedValue({
      list: [
        { item_price: { id: 'free-usd-monthly', item_id: 'free', item_type: 'plan', price: 0, currency_code: 'USD', period_unit: 'month', status: 'active' } },
        { item_price: { id: 'starter-usd-monthly', item_id: 'starter', item_type: 'plan', price: 600, currency_code: 'USD', period_unit: 'month', status: 'active' } },
        { item_price: { id: 'starter-inr-yearly', item_id: 'starter', item_type: 'plan', price: 540000, currency_code: 'INR', period_unit: 'year', status: 'active' } },
      ],
      next_offset: undefined,
    });
    mockChargebee.entitlement.list.mockResolvedValue({
      list: [
        { entitlement: { entity_id: 'starter-usd-monthly', feature_id: 'form_views', value: 'Unlimited' } },
        { entitlement: { entity_id: 'starter-usd-monthly', feature_id: 'form_submissions', value: '10000' } },
        { entitlement: { entity_id: 'starter-usd-monthly', feature_id: 'ai_credits', value: '2000' } },
      ],
      next_offset: undefined,
    });
  };

  describe('getAdminPlanCatalog', () => {
    it('returns every plan including hidden and enterprise, with smallest-unit prices and limits', async () => {
      setupCatalogMocks();

      const catalog = await getAdminPlanCatalog();

      expect(catalog.map((p) => p.id).sort()).toEqual(['enterprise', 'free', 'starter']);

      const starter = catalog.find((p) => p.id === 'starter')!;
      expect(starter).toMatchObject({
        name: 'Starter Plan',
        status: 'active',
        visibleOnPricingPage: true,
        limits: { views: null, submissions: 10000, aiCredits: 2000 },
      });
      expect(starter.prices).toEqual([
        { id: 'starter-usd-monthly', currency: 'USD', period: 'monthly', priceInSmallestUnit: 600, status: 'active' },
        { id: 'starter-inr-yearly', currency: 'INR', period: 'yearly', priceInSmallestUnit: 540000, status: 'active' },
      ]);

      // Enterprise is reported hidden regardless of its Chargebee checkout flag.
      const enterprise = catalog.find((p) => p.id === 'enterprise')!;
      expect(enterprise.visibleOnPricingPage).toBe(false);
    });

    it('treats an explicit "0" entitlement value as a real zero cap, not unlimited', async () => {
      setupCatalogMocks();
      mockChargebee.entitlement.list.mockResolvedValue({
        list: [
          { entitlement: { entity_id: 'starter-usd-monthly', feature_id: 'form_views', value: 'Unlimited' } },
          { entitlement: { entity_id: 'starter-usd-monthly', feature_id: 'form_submissions', value: '10000' } },
          { entitlement: { entity_id: 'starter-usd-monthly', feature_id: 'emails_sent', value: '0' } },
          { entitlement: { entity_id: 'starter-usd-monthly', feature_id: 'ai_credits', value: '2000' } },
        ],
        next_offset: undefined,
      });

      const catalog = await getAdminPlanCatalog();

      const starter = catalog.find((p) => p.id === 'starter')!;
      expect(starter.limits.emails).toBe(0);
    });
  });

  describe('createPlan', () => {
    const validParams = {
      id: 'pro',
      name: 'Pro Plan',
      description: 'A new tier',
      prices: [
        { currency: 'USD' as const, period: 'monthly' as const, priceInSmallestUnit: 900 },
        { currency: 'INR' as const, period: 'yearly' as const, priceInSmallestUnit: 720000 },
      ],
      limits: { views: null, submissions: 25000, emails: 12500, aiCredits: 5000 },
    };

    beforeEach(() => {
      process.env.CHARGEBEE_ITEM_FAMILY_ID = 'dculus-forms';
      mockChargebee.item.create.mockResolvedValue({ item: { id: 'pro' } });
      mockChargebee.itemPrice.create.mockResolvedValue({ item_price: {} });
      mockChargebee.entitlement.create.mockResolvedValue({ entitlement: {} });
    });

    afterEach(() => {
      delete process.env.CHARGEBEE_ITEM_FAMILY_ID;
    });

    it('creates the item, one price per combination, and upserts entitlements (hidden by default)', async () => {
      await createPlan(validParams);

      expect(mockChargebee.item.create).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'pro',
          name: 'Pro Plan',
          type: 'plan',
          item_family_id: 'dculus-forms',
          enabled_for_checkout: false,
        })
      );
      expect(mockChargebee.itemPrice.create).toHaveBeenCalledTimes(2);
      expect(mockChargebee.itemPrice.create).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'pro-usd-monthly',
          item_id: 'pro',
          currency_code: 'USD',
          price: 900,
          pricing_model: 'per_unit',
          period: 1,
          period_unit: 'month',
        })
      );
      expect(mockChargebee.itemPrice.create).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'pro-inr-yearly', period_unit: 'year', price: 720000 })
      );

      const entitlementCall = mockChargebee.entitlement.create.mock.calls[0][0];
      expect(entitlementCall.action).toBe('upsert');
      expect(entitlementCall.entitlements).toContainEqual({
        entity_id: 'pro-usd-monthly',
        entity_type: 'plan_price',
        feature_id: 'form_views',
        value: 'Unlimited',
      });
      expect(entitlementCall.entitlements).toContainEqual({
        entity_id: 'pro-inr-yearly',
        entity_type: 'plan_price',
        feature_id: 'form_submissions',
        value: '25000',
      });
    });

    it('rejects the reserved enterprise plan id and invalid ids without calling Chargebee', async () => {
      await expect(createPlan({ ...validParams, id: 'enterprise' })).rejects.toThrow('reserved');
      await expect(createPlan({ ...validParams, id: 'Bad ID!' })).rejects.toThrow('Plan id must be');
      expect(mockChargebee.item.create).not.toHaveBeenCalled();
    });

    it('repairs a duplicate price by updating its amount instead of failing', async () => {
      mockChargebee.itemPrice.create.mockRejectedValueOnce({
        api_error_code: 'duplicate_entry',
        message: 'Item price already exists',
      });
      mockChargebee.itemPrice.update.mockResolvedValue({ item_price: {} });

      await createPlan(validParams);

      expect(mockChargebee.itemPrice.update).toHaveBeenCalledWith('pro-usd-monthly', { price: 900 });
    });

    it('surfaces a partial-creation error when a price fails after the item was created', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      mockChargebee.itemPrice.create.mockRejectedValue(new Error('rate limited'));

      await expect(createPlan(validParams)).rejects.toThrow('partially created');
      loggerError.mockRestore();
    });
  });

  describe('updatePlan', () => {
    beforeEach(() => {
      setupCatalogMocks();
      mockChargebee.item.update.mockResolvedValue({ item: {} });
      mockChargebee.itemPrice.create.mockResolvedValue({ item_price: {} });
      mockChargebee.itemPrice.update.mockResolvedValue({ item_price: {} });
      mockChargebee.entitlement.create.mockResolvedValue({ entitlement: {} });
      vi.mocked(subscriptionRepository.updateManyByPlan).mockResolvedValue({ count: 3 } as any);
    });

    it('updates an existing price sending only the amount (currency/period are Chargebee-locked)', async () => {
      await updatePlan({
        id: 'starter',
        prices: [{ currency: 'USD', period: 'monthly', priceInSmallestUnit: 700 }],
      });

      expect(mockChargebee.itemPrice.update).toHaveBeenCalledWith('starter-usd-monthly', { price: 700 });
      expect(mockChargebee.itemPrice.create).not.toHaveBeenCalled();
    });

    it('creates missing currency/period combinations and attaches the plan\'s current limits to them', async () => {
      await updatePlan({
        id: 'starter',
        prices: [{ currency: 'USD', period: 'yearly', priceInSmallestUnit: 6600 }],
      });

      expect(mockChargebee.itemPrice.create).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'starter-usd-yearly', period_unit: 'year', price: 6600 })
      );
      const entitlementCall = mockChargebee.entitlement.create.mock.calls[0][0];
      expect(entitlementCall.entitlements).toContainEqual(
        expect.objectContaining({ entity_id: 'starter-usd-yearly', feature_id: 'form_submissions', value: '10000' })
      );
    });

    it('upserts entitlements for all active prices and backfills subscribed organizations when limits change', async () => {
      const result = await updatePlan({
        id: 'starter',
        limits: { views: 50000, submissions: null, emails: 2500, aiCredits: 4000 },
      });

      const entitlementCall = mockChargebee.entitlement.create.mock.calls[0][0];
      const entitledPriceIds = [...new Set(entitlementCall.entitlements.map((e: any) => e.entity_id))];
      expect(entitledPriceIds.sort()).toEqual(['starter-inr-yearly', 'starter-usd-monthly']);
      expect(entitlementCall.entitlements).toContainEqual(
        expect.objectContaining({ feature_id: 'form_views', value: '50000' })
      );
      expect(entitlementCall.entitlements).toContainEqual(
        expect.objectContaining({ feature_id: 'form_submissions', value: 'Unlimited' })
      );

      expect(subscriptionRepository.updateManyByPlan).toHaveBeenCalledWith('starter', {
        viewsLimit: 50000,
        submissionsLimit: null,
        emailsLimit: 2500,
        aiCreditsLimit: 4000,
      });
      expect(result.backfilledOrganizations).toBe(3);
    });

    it('rejects making the enterprise plan visible on the pricing page', async () => {
      await expect(
        updatePlan({ id: 'enterprise', visibleOnPricingPage: true })
      ).rejects.toThrow('never be visible');
      expect(mockChargebee.item.update).not.toHaveBeenCalled();
    });

    it('invalidates the public plans cache so the pricing page reflects changes immediately', async () => {
      // Prime the cache via the public path (uses the same list mocks).
      mockChargebee.item.retrieve.mockResolvedValue({
        item: { id: 'starter', name: 'Starter Plan', external_name: 'starter', enabled_for_checkout: true },
      });
      await getAvailablePlans();
      const callsAfterPrime = mockChargebee.itemPrice.list.mock.calls.length;

      await updatePlan({ id: 'starter', name: 'Starter Plan v2' });

      await getAvailablePlans();
      // The second getAvailablePlans must re-fetch (cache invalidated), not serve the cache.
      expect(mockChargebee.itemPrice.list.mock.calls.length).toBeGreaterThan(callsAfterPrime + 1);
    });
  });

  describe('archivePlan / unarchivePlan', () => {
    beforeEach(() => {
      mockChargebee.item.update.mockResolvedValue({ item: {} });
      mockChargebee.itemPrice.update.mockResolvedValue({ item_price: {} });
      mockChargebee.itemPrice.list.mockResolvedValue({
        list: [
          { item_price: { id: 'pro-usd-monthly', item_id: 'pro', status: 'active' } },
          { item_price: { id: 'pro-inr-yearly', item_id: 'pro', status: 'archived' } },
        ],
        next_offset: undefined,
      });
    });

    it('archives the item (hiding it from checkout) and its active prices only', async () => {
      await archivePlan('pro');

      expect(mockChargebee.item.update).toHaveBeenCalledWith('pro', {
        status: 'archived',
        enabled_for_checkout: false,
      });
      expect(mockChargebee.itemPrice.update).toHaveBeenCalledTimes(1);
      expect(mockChargebee.itemPrice.update).toHaveBeenCalledWith('pro-usd-monthly', { status: 'archived' });
    });

    it('refuses to archive the free and enterprise plans', async () => {
      await expect(archivePlan('free')).rejects.toThrow('cannot be archived');
      await expect(archivePlan('enterprise')).rejects.toThrow('cannot be archived');
      expect(mockChargebee.item.update).not.toHaveBeenCalled();
    });

    it('restores an archived plan and its archived prices', async () => {
      await unarchivePlan('pro');

      expect(mockChargebee.item.update).toHaveBeenCalledWith('pro', { status: 'active' });
      expect(mockChargebee.itemPrice.update).toHaveBeenCalledWith('pro-inr-yearly', { status: 'active' });
    });
  });

  describe('applyPlanLimitsToOrganizations', () => {
    it('bulk-updates all subscription rows on the plan and returns the count', async () => {
      vi.mocked(subscriptionRepository.updateManyByPlan).mockResolvedValue({ count: 5 } as any);

      const count = await applyPlanLimitsToOrganizations('starter', {
        views: null,
        submissions: 20000,
        emails: 10000,
        aiCredits: 3000,
      });

      expect(count).toBe(5);
      expect(subscriptionRepository.updateManyByPlan).toHaveBeenCalledWith('starter', {
        viewsLimit: null,
        submissionsLimit: 20000,
        emailsLimit: 10000,
        aiCreditsLimit: 3000,
      });
    });

    it('refuses to run for enterprise (limits are per-org, never catalog-driven)', async () => {
      await expect(
        applyPlanLimitsToOrganizations('enterprise', {
          views: null,
          submissions: null,
          emails: null,
          aiCredits: null,
        })
      ).rejects.toThrow('per organization');
      expect(subscriptionRepository.updateManyByPlan).not.toHaveBeenCalled();
    });
  });

  describe('changeOrganizationPlan', () => {
    beforeEach(() => {
      setupCatalogMocks();
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue({
        organizationId: 'org-1',
        chargebeeCustomerId: 'org_org-1',
        chargebeeSubscriptionId: 'cb_sub_1',
        currentPeriodStart: new Date('2026-01-01'),
        currentPeriodEnd: new Date('2026-02-01'),
      } as any);
      vi.mocked(subscriptionRepository.update).mockResolvedValue({} as any);
      mockChargebee.subscription.retrieve.mockResolvedValue({
        subscription: { subscription_items: [{ item_price_id: 'free-usd-monthly' }] },
      });
      mockChargebee.customer.retrieve.mockResolvedValue({ customer: {} });
      mockChargebee.subscription.updateForItems.mockResolvedValue({
        subscription: { current_term_start: 1704067200, current_term_end: 1706745600 },
      });
    });

    it('switches the Chargebee subscription without a unit_price override and syncs catalog limits to Postgres', async () => {
      await changeOrganizationPlan('org-1', 'starter');

      expect(mockChargebee.subscription.updateForItems).toHaveBeenCalledWith('cb_sub_1', {
        subscription_items: [{ item_price_id: 'starter-usd-monthly', quantity: 1 }],
        replace_items_list: true,
        auto_collection: 'off', // no payment source on file
      });
      expect(subscriptionRepository.update).toHaveBeenCalledWith({
        where: { organizationId: 'org-1' },
        data: expect.objectContaining({
          planId: 'starter',
          status: 'active',
          viewsLimit: null,
          submissionsLimit: 10000,
          aiCreditsLimit: 2000,
          // Abandons any pending (unpaid) enterprise deal so a later past_due
          // goes through ordinary dunning, not the stale enterprise checkout.
          enterpriseCurrency: null,
          enterprisePeriod: null,
          enterprisePriceInSmallestUnit: null,
          enterprisePendingActivation: false,
        }),
      });
    });

    it('carries over the org\'s current currency and period when the target plan offers it', async () => {
      mockChargebee.subscription.retrieve.mockResolvedValue({
        subscription: { subscription_items: [{ item_price_id: 'advanced-inr-yearly' }] },
      });

      await changeOrganizationPlan('org-1', 'starter');

      expect(mockChargebee.subscription.updateForItems).toHaveBeenCalledWith(
        'cb_sub_1',
        expect.objectContaining({
          subscription_items: [{ item_price_id: 'starter-inr-yearly', quantity: 1 }],
        })
      );
    });

    it('auto-charges when the customer has a payment source on file', async () => {
      mockChargebee.customer.retrieve.mockResolvedValue({
        customer: { primary_payment_source_id: 'pm_1' },
      });

      await changeOrganizationPlan('org-1', 'starter');

      expect(mockChargebee.subscription.updateForItems).toHaveBeenCalledWith(
        'cb_sub_1',
        expect.objectContaining({ auto_collection: 'on' })
      );
    });

    it('turns collection off for a $0 target without checking the payment method', async () => {
      await changeOrganizationPlan('org-1', 'free');

      expect(mockChargebee.customer.retrieve).not.toHaveBeenCalled();
      expect(mockChargebee.subscription.updateForItems).toHaveBeenCalledWith(
        'cb_sub_1',
        expect.objectContaining({ auto_collection: 'off' })
      );
    });

    it('repairs a missing Chargebee subscription by creating one instead of updating', async () => {
      vi.mocked(subscriptionRepository.findUnique).mockResolvedValue({
        organizationId: 'org-1',
        chargebeeCustomerId: 'org_org-1',
        chargebeeSubscriptionId: null,
        currentPeriodStart: new Date('2026-01-01'),
        currentPeriodEnd: new Date('2026-02-01'),
      } as any);
      mockChargebee.subscription.createWithItems.mockResolvedValue({
        subscription: { id: 'cb_sub_new', current_term_start: 1704067200, current_term_end: 1706745600 },
      });

      await changeOrganizationPlan('org-1', 'starter');

      expect(mockChargebee.subscription.createWithItems).toHaveBeenCalledWith(
        'org_org-1',
        expect.objectContaining({
          subscription_items: [{ item_price_id: 'starter-usd-monthly', quantity: 1 }],
        })
      );
      expect(subscriptionRepository.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ chargebeeSubscriptionId: 'cb_sub_new' }),
        })
      );
    });

    it('rejects enterprise and archived/unknown plans', async () => {
      await expect(changeOrganizationPlan('org-1', 'enterprise')).rejects.toThrow('enterprise flow');
      await expect(changeOrganizationPlan('org-1', 'nonexistent')).rejects.toThrow('does not exist');
      expect(mockChargebee.subscription.updateForItems).not.toHaveBeenCalled();
    });

    it('leaves Postgres untouched when the Chargebee call fails', async () => {
      const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {});
      mockChargebee.subscription.updateForItems.mockRejectedValue(new Error('Chargebee down'));

      await expect(changeOrganizationPlan('org-1', 'starter')).rejects.toThrow(
        'Failed to update Chargebee subscription: Chargebee down'
      );
      expect(subscriptionRepository.update).not.toHaveBeenCalled();
      loggerError.mockRestore();
    });
  });

  describe('invalidatePlansCache', () => {
    it('forces the next getAvailablePlans call to re-fetch from Chargebee', async () => {
      setupCatalogMocks();
      mockChargebee.item.retrieve.mockResolvedValue({
        item: { id: 'starter', name: 'Starter Plan', external_name: 'starter', enabled_for_checkout: true },
      });

      await getAvailablePlans();
      const callsAfterFirst = mockChargebee.itemPrice.list.mock.calls.length;

      // Cached — no new fetch.
      await getAvailablePlans();
      expect(mockChargebee.itemPrice.list.mock.calls.length).toBe(callsAfterFirst);

      invalidatePlansCache();
      await getAvailablePlans();
      expect(mockChargebee.itemPrice.list.mock.calls.length).toBeGreaterThan(callsAfterFirst);
    });
  });

  describe('add-ons', () => {
    const seedAddonCatalog = () => {
      mockChargebee.item.list.mockResolvedValue({
        list: [{ item: { id: 'extra-submissions', name: 'Extra', type: 'addon', status: 'active' } }],
      });
      mockChargebee.itemPrice.list.mockResolvedValue({
        list: [
          {
            item_price: {
              id: 'extra-submissions-usd-monthly',
              item_id: 'extra-submissions',
              item_type: 'addon',
              status: 'active',
              currency_code: 'USD',
              price: 1200,
              period_unit: 'month',
            },
          },
        ],
      });
      mockChargebee.entitlement.list.mockResolvedValue({
        list: [
          { entitlement: { entity_id: 'extra-submissions-usd-monthly', feature_id: 'form_submissions', value: '10000' } },
        ],
      });
    };

    it('lists only add-on items, with per-unit grants and prices', async () => {
      seedAddonCatalog();
      const addons = await getAdminAddonCatalog();
      expect(addons).toEqual([
        expect.objectContaining({
          id: 'extra-submissions',
          status: 'active',
          grants: { views: null, submissions: 10000, emails: null, aiCredits: null },
          prices: [expect.objectContaining({ currency: 'USD', priceInSmallestUnit: 1200, period: 'monthly' })],
        }),
      ]);
    });

    it('returns an empty catalog when Chargebee has no add-on items', async () => {
      // The seeded catalog's item.list returns plan items (no type: addon)
      await expect(getAdminAddonCatalog()).resolves.toEqual([]);
    });

    it('creates an add-on item, prices and addon_price entitlements', async () => {
      mockChargebee.item.retrieve.mockResolvedValue({ item: { item_family_id: 'dculus-forms' } });
      mockChargebee.item.create.mockResolvedValue({});
      mockChargebee.itemPrice.create.mockResolvedValue({});
      mockChargebee.entitlement.create.mockResolvedValue({});

      await createAddon({
        id: 'extra-ai',
        name: 'Extra AI',
        prices: [{ currency: 'USD', period: 'monthly', priceInSmallestUnit: 500 }],
        grants: { views: null, submissions: null, emails: null, aiCredits: 1000 },
      });

      expect(mockChargebee.item.create).toHaveBeenCalledWith(expect.objectContaining({ id: 'extra-ai', type: 'addon' }));
      expect(mockChargebee.item.create.mock.calls[0][0]).not.toHaveProperty('item_applicability');
      expect(mockChargebee.entitlement.create).toHaveBeenCalledWith({
        action: 'upsert',
        entitlements: [
          { entity_id: 'extra-ai-usd-monthly', entity_type: 'addon_price', feature_id: 'ai_credits', value: '1000' },
        ],
      });
    });

    it('rejects reserved ids and add-ons that grant nothing', async () => {
      const base = { name: 'X', prices: [{ currency: 'USD' as const, period: 'monthly' as const, priceInSmallestUnit: 100 }] };
      const none = { views: null, submissions: null, emails: null, aiCredits: null };
      await expect(createAddon({ ...base, id: 'enterprise', grants: { ...none, emails: 1 } })).rejects.toThrow(/reserved/);
      await expect(createAddon({ ...base, id: 'my-addon', grants: none })).rejects.toThrow(/at least one meter/);
      expect(mockChargebee.item.create).not.toHaveBeenCalled();
    });

    it('removes entitlements for meters whose grant is cleared on update', async () => {
      seedAddonCatalog();
      mockChargebee.entitlement.create.mockResolvedValue({});
      await updateAddon({
        id: 'extra-submissions',
        grants: { views: null, submissions: 20000, emails: null, aiCredits: null },
      });
      expect(mockChargebee.entitlement.create).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'upsert' })
      );
      expect(mockChargebee.entitlement.create).toHaveBeenCalledWith({
        action: 'remove',
        entitlements: [
          { entity_id: 'extra-submissions-usd-monthly', entity_type: 'addon_price', feature_id: 'form_views' },
        ],
      });
    });

    it('re-applying plan limits keeps each subscription\'s purchased add-on capacity', async () => {
      seedAddonCatalog();
      vi.mocked(subscriptionRepository.findManyByPlan).mockResolvedValue([
        { id: 'sub_1', organizationId: 'o1', chargebeeSubscriptionId: 'cb_1' },
      ] as any);
      mockChargebee.subscription.retrieve.mockResolvedValue({
        subscription: {
          subscription_items: [
            { item_id: 'extra-submissions', item_type: 'addon', item_price_id: 'extra-submissions-usd-monthly', quantity: 2 },
          ],
        },
      });
      vi.mocked(subscriptionRepository.update).mockResolvedValue({} as any);

      const count = await applyPlanLimitsToOrganizations('starter', {
        views: null,
        submissions: 10000,
        emails: 5000,
        aiCredits: 2000,
      });

      expect(count).toBe(1);
      expect(subscriptionRepository.update).toHaveBeenCalledWith({
        where: { id: 'sub_1' },
        data: expect.objectContaining({ submissionsLimit: 30000, viewsLimit: null }), // 10,000 + 2 x 10,000
      });
      expect(subscriptionRepository.updateManyByPlan).not.toHaveBeenCalled();
    });
  });


  describe('add-on purchase and resync', () => {
    const subItems = [
      { item_id: 'starter', item_type: 'plan', item_price_id: 'starter-usd-monthly', quantity: 1 },
      { item_id: 'extra-submissions', item_type: 'addon', item_price_id: 'extra-submissions-usd-monthly', quantity: 2 },
    ];

    it('plan checkout keeps add-ons the subscription already has', async () => {
      mockChargebee.subscription.retrieve.mockResolvedValue({ subscription: { subscription_items: subItems } });
      mockChargebee.hostedPage.checkoutExistingForItems.mockResolvedValue({ hosted_page: { url: 'https://c/h', id: 'hp' } });

      await createCheckoutHostedPage('cust_1', 'standard-usd-monthly', 'sub_1');

      expect(mockChargebee.hostedPage.checkoutExistingForItems).toHaveBeenCalledWith(
        expect.objectContaining({
          subscription_items: [
            { item_price_id: 'standard-usd-monthly', quantity: 1 },
            { item_price_id: 'extra-submissions-usd-monthly', quantity: 2 },
          ],
          replace_items_list: true,
        })
      );
    });

    const mockCatalogWithAddon = () => {
      mockChargebee.item.list.mockResolvedValue({
        list: [{ item: { id: 'extra-submissions', name: 'Extra', type: 'addon', status: 'active' } }],
      });
      mockChargebee.itemPrice.list.mockResolvedValue({
        list: [
          { item_price: { id: 'extra-submissions-usd-monthly', item_id: 'extra-submissions', status: 'active', currency_code: 'USD', price: 1200, period_unit: 'month' } },
          { item_price: { id: 'extra-submissions-inr-yearly', item_id: 'extra-submissions', status: 'active', currency_code: 'INR', price: 600000, period_unit: 'year' } },
        ],
      });
      mockChargebee.entitlement.list.mockResolvedValue({ list: [] });
    };

    it('add-on checkout picks the price matching the subscription cycle and keeps every item', async () => {
      mockCatalogWithAddon();
      mockChargebee.subscription.retrieve.mockResolvedValue({ subscription: { subscription_items: subItems } });
      mockChargebee.itemPrice.retrieve.mockResolvedValue({ item_price: { currency_code: 'USD', period_unit: 'month' } });
      mockChargebee.hostedPage.checkoutExistingForItems.mockResolvedValue({ hosted_page: { url: 'https://c/h', id: 'hp' } });

      await createAddonCheckoutHostedPage('sub_1', 'extra-submissions', 3);

      expect(mockChargebee.itemPrice.retrieve).toHaveBeenCalledWith('starter-usd-monthly');
      expect(mockChargebee.hostedPage.checkoutExistingForItems).toHaveBeenCalledWith(
        expect.objectContaining({
          subscription_items: [
            { item_price_id: 'starter-usd-monthly', quantity: 1 },
            { item_price_id: 'extra-submissions-usd-monthly', quantity: 5 }, // 2 existing + 3
          ],
        })
      );
    });

    it('add-on checkout fails when the add-on has no price for the subscription cycle', async () => {
      mockCatalogWithAddon();
      mockChargebee.subscription.retrieve.mockResolvedValue({ subscription: { subscription_items: [subItems[0]] } });
      mockChargebee.itemPrice.retrieve.mockResolvedValue({ item_price: { currency_code: 'USD', period_unit: 'year' } });

      await expect(createAddonCheckoutHostedPage('sub_1', 'extra-submissions', 1)).rejects.toThrow(
        /isn't offered for your plan's currency and billing period/
      );
      expect(mockChargebee.hostedPage.checkoutExistingForItems).not.toHaveBeenCalled();
    });

    it('lists only active add-ons that have an active price, with major-unit amounts', async () => {
      mockChargebee.item.list.mockResolvedValue({
        list: [
          { item: { id: 'extra-submissions', name: 'Extra', type: 'addon', status: 'active' } },
          { item: { id: 'old-addon', name: 'Old', type: 'addon', status: 'archived' } },
        ],
      });
      mockChargebee.itemPrice.list.mockResolvedValue({
        list: [
          { item_price: { id: 'extra-submissions-usd-monthly', item_id: 'extra-submissions', status: 'active', currency_code: 'USD', price: 1200, period_unit: 'month' } },
          { item_price: { id: 'old-addon-usd-monthly', item_id: 'old-addon', status: 'archived', currency_code: 'USD', price: 100, period_unit: 'month' } },
        ],
      });
      mockChargebee.entitlement.list.mockResolvedValue({ list: [] });

      const addons = await getAvailableAddons();
      expect(addons.map((a) => a.id)).toEqual(['extra-submissions']);
      expect(addons[0].prices).toEqual([{ id: 'extra-submissions-usd-monthly', currency: 'USD', amount: 12, period: 'month' }]);
    });

    it('resync updates only subscriptions that hold the add-on, from live items', async () => {
      mockChargebee.item.list.mockResolvedValue({ list: [] });
      mockChargebee.entitlement.list.mockImplementation(async (params: any) =>
        params?.entity_id?.is === 'extra-submissions-usd-monthly'
          ? { list: [{ entitlement: { entity_id: 'extra-submissions-usd-monthly', feature_id: 'form_submissions', value: '10000' } }] }
          : { list: TEST_CATALOG.flatMap((p) => FEATURES.map((f, i) => ({ entitlement: { entity_id: `${p.id}-usd-monthly`, feature_id: f, value: p.limits[i] } }))) }
      );
      mockChargebee.subscription.list.mockResolvedValue({
        list: [
          { subscription: { id: 'cb_holder', subscription_items: subItems } },
          { subscription: { id: 'cb_plain', subscription_items: [subItems[0]] } },
        ],
      });
      vi.mocked(subscriptionRepository.findMany).mockResolvedValue([
        { id: 'row_1', planId: 'starter', chargebeeSubscriptionId: 'cb_holder' },
      ] as any);
      vi.mocked(subscriptionRepository.update).mockResolvedValue({} as any);

      const count = await resyncSubscriptionsForAddon('extra-submissions');

      expect(count).toBe(1);
      expect(subscriptionRepository.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ chargebeeSubscriptionId: { in: ['cb_holder'] } }) })
      );
      expect(subscriptionRepository.update).toHaveBeenCalledWith({
        where: { id: 'row_1' },
        data: expect.objectContaining({ submissionsLimit: 30000 }), // 10,000 plan + 2 x 10,000
      });
    });
  });

});
