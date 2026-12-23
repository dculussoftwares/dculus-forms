import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { subscriptionResolvers } from '../subscriptions.js';
import { GraphQLError } from '#graphql-errors';
import { prisma } from '../../../lib/prisma.js';
import * as chargebeeService from '../../../services/chargebeeService.js';
import * as betterAuthMiddleware from '../../../middleware/better-auth-middleware.js';

// Mock all dependencies
vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    subscription: {
      findUnique: vi.fn(),
    },
    organization: {
      findUnique: vi.fn(),
    },
    member: {
      findFirst: vi.fn(),
    },
  },
}));

vi.mock('../../../services/chargebeeService.js', () => ({
  getAvailablePlans: vi.fn(),
  createCheckoutHostedPage: vi.fn(),
  createAddonCheckoutHostedPage: vi.fn(),
  getAvailableAddons: vi.fn(),
  getSubscriptionBillingCycle: vi.fn(),
  isChargebeeSubscriptionMissing: vi.fn(),
  ensureChargebeeCustomer: vi.fn(),
  createPortalSession: vi.fn(),
  createChargebeeCustomer: vi.fn(),
  createFreeSubscription: vi.fn(),
  getEnterpriseCheckoutUrl: vi.fn(),
  syncFromHostedPage: vi.fn(),
}));

vi.mock('../../../middleware/better-auth-middleware.js', () => ({
  requireAuth: vi.fn(),
  requireOrganizationMembership: vi.fn(),
}));

vi.mock('../../../lib/logger.js', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

describe('Subscription Resolvers', () => {
  const mockContext = {
    auth: {
      user: {
        id: 'user-123',
        email: 'test@example.com',
        name: 'Test User',
      },
      session: {
        id: 'session-123',
        activeOrganizationId: 'org-123',
      },
      isAuthenticated: true,
    },
  };

  const mockSubscription = {
    id: 'sub-123',
    organizationId: 'org-123',
    chargebeeCustomerId: 'cust_123',
    chargebeeSubscriptionId: 'cb_sub_123',
    planId: 'free',
    status: 'active',
    viewsUsed: 100,
    viewsLimit: 10000,
    submissionsUsed: 50,
    submissionsLimit: 1000,
    currentPeriodStart: new Date('2024-01-01'),
    currentPeriodEnd: new Date('2024-02-01'),
  };

  const mockOrganization = {
    id: 'org-123',
    name: 'Test Organization',
    slug: 'test-org',
    logo: null,
    createdAt: new Date('2024-01-01'),
    updatedAt: new Date('2024-01-01'),
  };

  const mockMember = {
    id: 'member-123',
    userId: 'user-123',
    organizationId: 'org-123',
    role: 'owner',
    createdAt: new Date('2024-01-01'),
    user: {
      id: 'user-123',
      email: 'test@example.com',
      name: 'Test User',
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(chargebeeService.getAvailablePlans).mockResolvedValue([
      { id: 'starter', prices: [{ id: 'starter-monthly' }] },
    ] as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Billing authorization (S03-03)', () => {
    const memberContext = mockContext;

    beforeEach(() => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth as any);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue({
        ...mockMember,
        role: 'member',
      } as any);
    });

    it('rejects checkout, portal and enterprise payment for non-owners', async () => {
      await expect(
        subscriptionResolvers.Mutation.createCheckoutSession(
          {},
          { itemPriceId: 'starter-monthly' },
          memberContext
        )
      ).rejects.toThrow(/only the organization owner/);
      await expect(
        subscriptionResolvers.Mutation.createPortalSession({}, {}, memberContext)
      ).rejects.toThrow(/only the organization owner/);
      await expect(
        subscriptionResolvers.Mutation.completeEnterprisePayment({}, {}, memberContext)
      ).rejects.toThrow(/only the organization owner/);

      expect(chargebeeService.createCheckoutHostedPage).not.toHaveBeenCalled();
      expect(chargebeeService.createPortalSession).not.toHaveBeenCalled();
      expect(chargebeeService.getEnterpriseCheckoutUrl).not.toHaveBeenCalled();
    });

    it('rejects an item price that is not in the public plan catalog', async () => {
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );

      await expect(
        subscriptionResolvers.Mutation.createCheckoutSession(
          {},
          { itemPriceId: 'enterprise-private-price' },
          mockContext
        )
      ).rejects.toThrow('Invalid item price ID');
      expect(chargebeeService.createCheckoutHostedPage).not.toHaveBeenCalled();
    });
  });

  describe('Query: availablePlans', () => {
    it('should return available plans from Chargebee', async () => {
      const mockPlans = [
        {
          id: 'free',
          name: 'Free Plan',
          price: 0,
          currency: 'USD',
          interval: 'month',
          features: ['10,000 views', '1,000 submissions'],
        },
        {
          id: 'starter',
          name: 'Starter Plan',
          price: 29,
          currency: 'USD',
          interval: 'month',
          features: ['Unlimited views', '10,000 submissions'],
        },
      ];

      vi.mocked(chargebeeService.getAvailablePlans).mockResolvedValue(mockPlans);
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth as any);

      const result = await subscriptionResolvers.Query.availablePlans({}, {}, mockContext);

      expect(result).toEqual(mockPlans);
      expect(chargebeeService.getAvailablePlans).toHaveBeenCalledTimes(1);
      expect(betterAuthMiddleware.requireAuth).toHaveBeenCalledWith(mockContext.auth);
    });

    it('should handle errors from Chargebee service', async () => {
      vi.mocked(chargebeeService.getAvailablePlans).mockRejectedValue(
        new Error('Chargebee API error')
      );
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth as any);

      await expect(subscriptionResolvers.Query.availablePlans({}, {}, mockContext)).rejects.toThrow(
        'Chargebee API error'
      );
    });
  });

  describe('Mutation: createCheckoutSession', () => {
    it('recreates the customer and starts a new subscription when Chargebee lost the stored one', async () => {
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(mockMember as any);
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(mockSubscription as any);
      vi.mocked(prisma.organization.findUnique).mockResolvedValue({ id: 'org-123', name: 'Acme' } as any);
      vi.mocked(chargebeeService.isChargebeeSubscriptionMissing).mockResolvedValueOnce(true);
      vi.mocked(chargebeeService.createCheckoutHostedPage).mockResolvedValue({
        url: 'https://chargebee.com/checkout/new',
        id: 'hp_new',
      });

      await subscriptionResolvers.Mutation.createCheckoutSession(
        {},
        { itemPriceId: 'starter-monthly' },
        mockContext
      );

      expect(chargebeeService.ensureChargebeeCustomer).toHaveBeenCalledWith(
        'org-123',
        'Acme',
        'test@example.com'
      );
      expect(chargebeeService.createCheckoutHostedPage).toHaveBeenCalledWith(
        'cust_123',
        'starter-monthly',
        null
      );
    });

    it('should create checkout session successfully', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(mockSubscription as any);
      vi.mocked(chargebeeService.createCheckoutHostedPage).mockResolvedValue({
        url: 'https://chargebee.com/checkout/12345',
        id: 'hosted_page_123',
      });

      const result = await subscriptionResolvers.Mutation.createCheckoutSession(
        {},
        { itemPriceId: 'starter-monthly' },
        mockContext
      );

      expect(result).toEqual({
        url: 'https://chargebee.com/checkout/12345',
        hostedPageId: 'hosted_page_123',
      });
      expect(betterAuthMiddleware.requireAuth).toHaveBeenCalledWith(mockContext.auth);
      expect(betterAuthMiddleware.requireOrganizationMembership).toHaveBeenCalledWith(
        mockContext.auth,
        'org-123'
      );
      expect(prisma.subscription.findUnique).toHaveBeenCalledWith({
        where: { organizationId: 'org-123' },
      });
      expect(chargebeeService.createCheckoutHostedPage).toHaveBeenCalledWith(
        'cust_123',
        'starter-monthly',
        'cb_sub_123'
      );
    });

    it('starts a new subscription when a free org picks another currency', async () => {
      vi.mocked(chargebeeService.getAvailablePlans).mockResolvedValue([
        { id: 'starter', prices: [{ id: 'starter-inr-monthly', currency: 'INR' }] },
      ] as any);
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth as any);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(mockSubscription as any);
      vi.mocked(chargebeeService.getSubscriptionBillingCycle).mockResolvedValue({
        currency: 'USD',
        period: 'month',
      });
      vi.mocked(chargebeeService.createCheckoutHostedPage).mockResolvedValue({
        url: 'https://chargebee.com/checkout/12345',
        id: 'hosted_page_123',
      });

      await subscriptionResolvers.Mutation.createCheckoutSession(
        {},
        { itemPriceId: 'starter-inr-monthly' },
        mockContext
      );

      expect(chargebeeService.createCheckoutHostedPage).toHaveBeenCalledWith(
        'cust_123',
        'starter-inr-monthly',
        null
      );
    });

    it('rejects a price in a different currency from an existing paid subscription', async () => {
      vi.mocked(chargebeeService.getAvailablePlans).mockResolvedValue([
        { id: 'standard', prices: [{ id: 'standard-inr-monthly', currency: 'INR' }] },
      ] as any);
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth as any);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue({
        ...mockSubscription,
        planId: 'starter',
      } as any);
      vi.mocked(chargebeeService.getSubscriptionBillingCycle).mockResolvedValue({
        currency: 'USD',
        period: 'month',
      });

      await expect(
        subscriptionResolvers.Mutation.createCheckoutSession(
          {},
          { itemPriceId: 'standard-inr-monthly' },
          mockContext
        )
      ).rejects.toMatchObject({
        message: 'Your subscription is billed in USD. Choose a USD price to upgrade.',
        extensions: { code: 'BAD_USER_INPUT' },
      });
      expect(chargebeeService.createCheckoutHostedPage).not.toHaveBeenCalled();
    });

    it('allows a price in the same currency as the existing subscription', async () => {
      vi.mocked(chargebeeService.getAvailablePlans).mockResolvedValue([
        { id: 'starter', prices: [{ id: 'starter-usd-monthly', currency: 'USD' }] },
      ] as any);
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth as any);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(mockSubscription as any);
      vi.mocked(chargebeeService.getSubscriptionBillingCycle).mockResolvedValue({
        currency: 'USD',
        period: 'month',
      });
      vi.mocked(chargebeeService.createCheckoutHostedPage).mockResolvedValue({
        url: 'https://chargebee.com/checkout/12345',
        id: 'hosted_page_123',
      });

      await subscriptionResolvers.Mutation.createCheckoutSession(
        {},
        { itemPriceId: 'starter-usd-monthly' },
        mockContext
      );

      expect(chargebeeService.createCheckoutHostedPage).toHaveBeenCalledWith(
        'cust_123',
        'starter-usd-monthly',
        'cb_sub_123'
      );
    });

    it('explains a missing Chargebee payment gateway instead of a generic failure', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth as any);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(mockSubscription as any);
      vi.mocked(chargebeeService.createCheckoutHostedPage).mockRejectedValue(
        Object.assign(new Error("Failed to create checkout page: No applicable gateway's found"), {
          chargebeeErrorCode: 'no_applicable_gateway',
        })
      );

      await expect(
        subscriptionResolvers.Mutation.createCheckoutSession(
          {},
          { itemPriceId: 'starter-monthly' },
          mockContext
        )
      ).rejects.toThrow('Online payment is not available right now. Please contact support to upgrade.');
    });

    it('starts a new Chargebee subscription when the stored one is cancelled', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth as any);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue({
        ...mockSubscription,
        status: 'cancelled',
      } as any);
      vi.mocked(chargebeeService.createCheckoutHostedPage).mockResolvedValue({
        url: 'https://chargebee.com/checkout/12345',
        id: 'hosted_page_123',
      });

      await subscriptionResolvers.Mutation.createCheckoutSession(
        {},
        { itemPriceId: 'starter-monthly' },
        mockContext
      );

      expect(chargebeeService.createCheckoutHostedPage).toHaveBeenCalledWith(
        'cust_123',
        'starter-monthly',
        null
      );
    });

    it('should throw error when user is not authenticated', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockImplementation(() => {
        throw new GraphQLError('Authentication required');
      });

      await expect(
        subscriptionResolvers.Mutation.createCheckoutSession(
          {},
          { itemPriceId: 'starter-monthly' },
          mockContext
        )
      ).rejects.toThrow('Authentication required');
    });

    it('should throw error when no active organization', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);

      const contextWithoutOrg = {
        auth: {
          user: mockContext.auth.user,
          session: { id: 'session-123' },
          isAuthenticated: true,
        },
      };

      await expect(
        subscriptionResolvers.Mutation.createCheckoutSession(
          {},
          { itemPriceId: 'starter-monthly' },
          contextWithoutOrg
        )
      ).rejects.toThrow('No active organization');
    });

    it('should throw error when user is not organization member', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockRejectedValue(
        new GraphQLError('Not a member of this organization')
      );

      await expect(
        subscriptionResolvers.Mutation.createCheckoutSession(
          {},
          { itemPriceId: 'starter-monthly' },
          mockContext
        )
      ).rejects.toThrow('Not a member of this organization');
    });

    it('should throw error when subscription not found', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(null);

      await expect(
        subscriptionResolvers.Mutation.createCheckoutSession(
          {},
          { itemPriceId: 'starter-monthly' },
          mockContext
        )
      ).rejects.toThrow('No subscription found for organization');
    });

    it('should handle Chargebee service errors gracefully', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(mockSubscription as any);
      vi.mocked(chargebeeService.createCheckoutHostedPage).mockRejectedValue(
        new Error('Payment gateway error')
      );

      await expect(
        subscriptionResolvers.Mutation.createCheckoutSession(
          {},
          { itemPriceId: 'starter-monthly' },
          mockContext
        )
      ).rejects.toThrow(/^Failed to create checkout session$/);
    });

    it('throws when itemPriceId is empty or invalid', async () => {
      await expect(
        subscriptionResolvers.Mutation.createCheckoutSession(
          {},
          { itemPriceId: '' },
          mockContext
        )
      ).rejects.toThrow('Invalid item price ID format');
    });
  });

  describe('Mutation: syncCheckoutSession', () => {
    it('syncs immediately and returns the refreshed subscription when the hosted page succeeded', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth as any);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(chargebeeService.syncFromHostedPage).mockResolvedValue({
        synced: true,
        state: 'succeeded',
      });
      const syncedSubscription = { ...mockSubscription, planId: 'starter', status: 'active' };
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(syncedSubscription as any);

      const result = await subscriptionResolvers.Mutation.syncCheckoutSession(
        {},
        { hostedPageId: 'hosted_page_123' },
        mockContext
      );

      expect(result).toEqual({ synced: true, subscription: syncedSubscription });
      expect(chargebeeService.syncFromHostedPage).toHaveBeenCalledWith(
        'hosted_page_123',
        'org-123'
      );
    });

    it('returns synced=false without throwing when checkout has not completed yet', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth as any);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(chargebeeService.syncFromHostedPage).mockResolvedValue({
        synced: false,
        state: 'created',
      });
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(mockSubscription as any);

      const result = await subscriptionResolvers.Mutation.syncCheckoutSession(
        {},
        { hostedPageId: 'hosted_page_123' },
        mockContext
      );

      expect(result).toEqual({ synced: false, subscription: mockSubscription });
    });

    it('swallows Chargebee errors and returns synced=false instead of throwing (best-effort fallback)', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth as any);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(chargebeeService.syncFromHostedPage).mockRejectedValue(
        new Error('Chargebee API error')
      );
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(mockSubscription as any);

      const result = await subscriptionResolvers.Mutation.syncCheckoutSession(
        {},
        { hostedPageId: 'hosted_page_123' },
        mockContext
      );

      expect(result).toEqual({ synced: false, subscription: mockSubscription });
    });

    it('throws when hostedPageId is empty or invalid', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth as any);

      await expect(
        subscriptionResolvers.Mutation.syncCheckoutSession(
          {},
          { hostedPageId: '' },
          mockContext
        )
      ).rejects.toThrow('Invalid hosted page ID format');
      expect(chargebeeService.syncFromHostedPage).not.toHaveBeenCalled();
    });

    it('throws when no active organization', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth as any);

      const contextWithoutOrg = {
        auth: {
          user: mockContext.auth.user,
          session: { id: 'session-123' },
          isAuthenticated: true,
        },
      };

      await expect(
        subscriptionResolvers.Mutation.syncCheckoutSession(
          {},
          { hostedPageId: 'hosted_page_123' },
          contextWithoutOrg
        )
      ).rejects.toThrow('No active organization');
    });

    it('rejects non-owner members without calling Chargebee', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth as any);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue({
        ...mockMember,
        role: 'member',
      } as any);

      await expect(
        subscriptionResolvers.Mutation.syncCheckoutSession(
          {},
          { hostedPageId: 'hosted_page_123' },
          mockContext
        )
      ).rejects.toThrow('only the organization owner');
      expect(chargebeeService.syncFromHostedPage).not.toHaveBeenCalled();
    });

    it('throws when user is not organization member', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth as any);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockRejectedValue(
        new GraphQLError('Not a member of this organization')
      );

      await expect(
        subscriptionResolvers.Mutation.syncCheckoutSession(
          {},
          { hostedPageId: 'hosted_page_123' },
          mockContext
        )
      ).rejects.toThrow('Not a member of this organization');
    });
  });

  describe('Mutation: createPortalSession', () => {
    it('should create portal session successfully', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(mockSubscription as any);
      vi.mocked(chargebeeService.createPortalSession).mockResolvedValue(
        'https://chargebee.com/portal/12345'
      );

      const result = await subscriptionResolvers.Mutation.createPortalSession(
        {},
        {},
        mockContext
      );

      expect(result).toEqual({
        url: 'https://chargebee.com/portal/12345',
      });
      expect(betterAuthMiddleware.requireAuth).toHaveBeenCalledWith(mockContext.auth);
      expect(betterAuthMiddleware.requireOrganizationMembership).toHaveBeenCalledWith(
        mockContext.auth,
        'org-123'
      );
      expect(prisma.subscription.findUnique).toHaveBeenCalledWith({
        where: { organizationId: 'org-123' },
      });
      expect(chargebeeService.createPortalSession).toHaveBeenCalledWith('cust_123');
    });

    it('should throw error when user is not authenticated', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockImplementation(() => {
        throw new GraphQLError('Authentication required');
      });

      await expect(
        subscriptionResolvers.Mutation.createPortalSession({}, {}, mockContext)
      ).rejects.toThrow('Authentication required');
    });

    it('should throw error when no active organization', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);

      const contextWithoutOrg = {
        auth: {
          user: mockContext.auth.user,
          session: { id: 'session-123' },
          isAuthenticated: true,
        },
      };

      await expect(
        subscriptionResolvers.Mutation.createPortalSession({}, {}, contextWithoutOrg)
      ).rejects.toThrow('No active organization');
    });

    it('should throw error when user is not organization member', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockRejectedValue(
        new GraphQLError('Not a member of this organization')
      );

      await expect(
        subscriptionResolvers.Mutation.createPortalSession({}, {}, mockContext)
      ).rejects.toThrow('Not a member of this organization');
    });

    it('should throw error when subscription not found', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(null);

      await expect(
        subscriptionResolvers.Mutation.createPortalSession({}, {}, mockContext)
      ).rejects.toThrow('No subscription found for organization');
    });

    it('should handle Chargebee service errors gracefully', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(mockSubscription as any);
      vi.mocked(chargebeeService.createPortalSession).mockRejectedValue(
        new Error('Portal access denied')
      );

      await expect(
        subscriptionResolvers.Mutation.createPortalSession({}, {}, mockContext)
      ).rejects.toThrow(/^Failed to create portal session$/);
    });
  });

  describe('Mutation: initializeOrganizationSubscription', () => {
    it('should initialize subscription successfully', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(prisma.subscription.findUnique)
        .mockResolvedValueOnce(null) // First check - no existing subscription
        .mockResolvedValueOnce(mockSubscription as any); // After creation
      vi.mocked(prisma.organization.findUnique).mockResolvedValue(mockOrganization as any);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(prisma.member.findFirst).mockResolvedValue(mockMember as any);
      vi.mocked(chargebeeService.createChargebeeCustomer).mockResolvedValue('cust_123');
      vi.mocked(chargebeeService.createFreeSubscription).mockResolvedValue(undefined);

      const result = await subscriptionResolvers.Mutation.initializeOrganizationSubscription(
        {},
        { organizationId: 'org-123' },
        mockContext
      );

      expect(result).toEqual({
        success: true,
        subscription: mockSubscription,
        message: 'Free subscription created successfully',
      });
      expect(betterAuthMiddleware.requireAuth).toHaveBeenCalledWith(mockContext.auth);
      expect(prisma.subscription.findUnique).toHaveBeenCalledWith({
        where: { organizationId: 'org-123' },
      });
      expect(prisma.organization.findUnique).toHaveBeenCalledWith({
        where: { id: 'org-123' },
      });
      expect(betterAuthMiddleware.requireOrganizationMembership).toHaveBeenCalledWith(
        mockContext.auth,
        'org-123'
      );
      expect(chargebeeService.createChargebeeCustomer).toHaveBeenCalledWith(
        'org-123',
        'Test Organization',
        'test@example.com'
      );
      expect(chargebeeService.createFreeSubscription).toHaveBeenCalledWith('org-123', 'cust_123');
    });

    it('should return existing subscription if already initialized', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(mockSubscription as any);

      const result = await subscriptionResolvers.Mutation.initializeOrganizationSubscription(
        {},
        { organizationId: 'org-123' },
        mockContext
      );

      expect(result).toEqual({
        success: true,
        subscription: mockSubscription,
        message: 'Subscription already exists',
      });
      expect(prisma.organization.findUnique).not.toHaveBeenCalled();
      expect(chargebeeService.createChargebeeCustomer).not.toHaveBeenCalled();
    });

    it('should throw error when user is not authenticated', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockImplementation(() => {
        throw new GraphQLError('Authentication required');
      });

      await expect(
        subscriptionResolvers.Mutation.initializeOrganizationSubscription(
          {},
          { organizationId: 'org-123' },
          mockContext
        )
      ).rejects.toThrow('Authentication required');
    });

    it('should return error when organization not found', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.organization.findUnique).mockResolvedValue(null);

      const result = await subscriptionResolvers.Mutation.initializeOrganizationSubscription(
        {},
        { organizationId: 'org-123' },
        mockContext
      );

      expect(result.success).toBe(false);
      expect(result.subscription).toBeNull();
      expect(result.message).toBe('Failed to initialize subscription');
    });

    it('rejects non-members before looking up any subscription data', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(mockSubscription as any);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockRejectedValue(
        new GraphQLError('Not a member of this organization')
      );

      await expect(
        subscriptionResolvers.Mutation.initializeOrganizationSubscription(
          {},
          { organizationId: 'org-123' },
          mockContext
        )
      ).rejects.toThrow('Not a member of this organization');
      expect(prisma.subscription.findUnique).not.toHaveBeenCalled();
    });

    it('rejects non-owner members before returning an existing subscription', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(mockSubscription as any);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue({
        ...mockMember,
        role: 'member',
      } as any);

      await expect(
        subscriptionResolvers.Mutation.initializeOrganizationSubscription(
          {},
          { organizationId: 'org-123' },
          mockContext
        )
      ).rejects.toThrow('only the organization owner');
      expect(prisma.subscription.findUnique).not.toHaveBeenCalled();
    });

    it('uses fallback message when error has no message property', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.organization.findUnique).mockResolvedValue(mockOrganization as any);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(mockMember as any);
      vi.mocked(chargebeeService.createFreeSubscription).mockRejectedValue({ code: 'ERR' });

      const result = await subscriptionResolvers.Mutation.initializeOrganizationSubscription(
        {},
        { organizationId: 'org-123' },
        mockContext
      );

      expect(result.success).toBe(false);
      expect(result.message).toBe('Failed to initialize subscription');
    });


    it('should return error when organization owner not found', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.organization.findUnique).mockResolvedValue(mockOrganization as any);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(prisma.member.findFirst).mockResolvedValue(null);

      const result = await subscriptionResolvers.Mutation.initializeOrganizationSubscription(
        {},
        { organizationId: 'org-123' },
        mockContext
      );

      expect(result.success).toBe(false);
      expect(result.subscription).toBeNull();
      expect(result.message).toBe('Failed to initialize subscription');
    });

    it('should handle Chargebee customer creation errors', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.organization.findUnique).mockResolvedValue(mockOrganization as any);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(prisma.member.findFirst).mockResolvedValue(mockMember as any);
      vi.mocked(chargebeeService.createChargebeeCustomer).mockRejectedValue(
        new Error('Chargebee API error')
      );

      const result = await subscriptionResolvers.Mutation.initializeOrganizationSubscription(
        {},
        { organizationId: 'org-123' },
        mockContext
      );

      expect(result.success).toBe(false);
      expect(result.subscription).toBeNull();
      expect(result.message).toBe('Failed to initialize subscription');
    });

    it('should handle subscription creation errors', async () => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.organization.findUnique).mockResolvedValue(mockOrganization as any);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(prisma.member.findFirst).mockResolvedValue(mockMember as any);
      vi.mocked(chargebeeService.createChargebeeCustomer).mockResolvedValue('cust_123');
      vi.mocked(chargebeeService.createFreeSubscription).mockRejectedValue(
        new Error('Database error')
      );

      const result = await subscriptionResolvers.Mutation.initializeOrganizationSubscription(
        {},
        { organizationId: 'org-123' },
        mockContext
      );

      expect(result.success).toBe(false);
      expect(result.subscription).toBeNull();
      expect(result.message).toBe('Failed to initialize subscription');
    });
  });

  describe('Organization: subscription', () => {
    const memberContext = mockContext as any;

    it('returns the subscription to a member of the organization', async () => {
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(mockSubscription as any);

      const result = await subscriptionResolvers.Organization.subscription(
        { id: 'org-123' },
        {},
        memberContext
      );

      expect(result).toEqual(mockSubscription);
      expect(prisma.subscription.findUnique).toHaveBeenCalledWith({
        where: { organizationId: 'org-123' },
      });
    });

    it('returns null when subscription not found', async () => {
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(
        mockMember as any
      );
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(null);

      const result = await subscriptionResolvers.Organization.subscription(
        { id: 'org-123' },
        {},
        memberContext
      );

      expect(result).toBeNull();
    });

    it('returns null for anonymous callers without touching the database', async () => {
      const result = await subscriptionResolvers.Organization.subscription(
        { id: 'org-123' },
        {},
        { auth: { user: null, session: null, isAuthenticated: false } }
      );

      expect(result).toBeNull();
      expect(prisma.subscription.findUnique).not.toHaveBeenCalled();
    });

    it('returns null for authenticated users who are not members', async () => {
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockRejectedValue(
        new GraphQLError('Access denied')
      );

      const result = await subscriptionResolvers.Organization.subscription(
        { id: 'org-123' },
        {},
        memberContext
      );

      expect(result).toBeNull();
      expect(prisma.subscription.findUnique).not.toHaveBeenCalled();
    });

    it('allows system admins without an org membership', async () => {
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(mockSubscription as any);

      const result = await subscriptionResolvers.Organization.subscription(
        { id: 'org-123' },
        {},
        {
          auth: {
            user: { id: 'admin-1', role: 'admin' },
            session: null,
            isAuthenticated: true,
          },
        }
      );

      expect(result).toEqual(mockSubscription);
      expect(betterAuthMiddleware.requireOrganizationMembership).not.toHaveBeenCalled();
    });
  });

  describe('Subscription: organization', () => {
    it('should return organization for subscription', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue(mockOrganization as any);

      const result = await subscriptionResolvers.Subscription.organization(
        mockSubscription as any
      );

      expect(result).toEqual(mockOrganization);
      expect(prisma.organization.findUnique).toHaveBeenCalledWith({
        where: { id: 'org-123' },
      });
    });

    it('should return null when organization not found', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue(null);

      const result = await subscriptionResolvers.Subscription.organization(
        mockSubscription as any
      );

      expect(result).toBeNull();
    });
  });

  describe('Subscription: usage', () => {
    it('should calculate usage with limited views and submissions', () => {
      const subscription = {
        viewsUsed: 1000,
        viewsLimit: 10000,
        submissionsUsed: 100,
        submissionsLimit: 1000,
        emailsUsed: 10,
        emailsLimit: 100,
      };

      const result = subscriptionResolvers.Subscription.usage(subscription as any);

      expect(result).toEqual({
        views: {
          used: 1000,
          limit: 10000,
          unlimited: false,
          percentage: 10,
          exceeded: false,
        },
        submissions: {
          used: 100,
          limit: 1000,
          unlimited: false,
          percentage: 10,
          exceeded: false,
        },
        emails: {
          used: 10,
          limit: 100,
          unlimited: false,
          percentage: 10,
          exceeded: false,
        },
      });
    });

    it('should calculate usage with unlimited views', () => {
      const subscription = {
        viewsUsed: 50000,
        viewsLimit: null,
        submissionsUsed: 500,
        submissionsLimit: 10000,
        emailsUsed: 20,
        emailsLimit: 200,
      };

      const result = subscriptionResolvers.Subscription.usage(subscription as any);

      expect(result).toEqual({
        views: {
          used: 50000,
          limit: null,
          unlimited: true,
          percentage: null,
          exceeded: false,
        },
        submissions: {
          used: 500,
          limit: 10000,
          unlimited: false,
          percentage: 5,
          exceeded: false,
        },
        emails: {
          used: 20,
          limit: 200,
          unlimited: false,
          percentage: 10,
          exceeded: false,
        },
      });
    });

    it('should detect exceeded views limit', () => {
      const subscription = {
        viewsUsed: 11000,
        viewsLimit: 10000,
        submissionsUsed: 500,
        submissionsLimit: 1000,
      };

      const result = subscriptionResolvers.Subscription.usage(subscription as any);

      expect(result.views.exceeded).toBe(true);
      expect(result.views.percentage).toBeCloseTo(110, 5);
      expect(result.submissions.exceeded).toBe(false);
    });

    it('should detect exceeded submissions limit', () => {
      const subscription = {
        viewsUsed: 5000,
        viewsLimit: 10000,
        submissionsUsed: 1500,
        submissionsLimit: 1000,
      };

      const result = subscriptionResolvers.Subscription.usage(subscription as any);

      expect(result.views.exceeded).toBe(false);
      expect(result.submissions.exceeded).toBe(true);
      expect(result.submissions.percentage).toBe(150);
    });

    it('should handle zero usage', () => {
      const subscription = {
        viewsUsed: 0,
        viewsLimit: 10000,
        submissionsUsed: 0,
        submissionsLimit: 1000,
        emailsUsed: 0,
        emailsLimit: 100,
      };

      const result = subscriptionResolvers.Subscription.usage(subscription as any);

      expect(result).toEqual({
        views: {
          used: 0,
          limit: 10000,
          unlimited: false,
          percentage: 0,
          exceeded: false,
        },
        submissions: {
          used: 0,
          limit: 1000,
          unlimited: false,
          percentage: 0,
          exceeded: false,
        },
        emails: {
          used: 0,
          limit: 100,
          unlimited: false,
          percentage: 0,
          exceeded: false,
        },
      });
    });

    it('should handle at-limit usage', () => {
      const subscription = {
        viewsUsed: 10000,
        viewsLimit: 10000,
        submissionsUsed: 1000,
        submissionsLimit: 1000,
      };

      const result = subscriptionResolvers.Subscription.usage(subscription as any);

      expect(result.views.exceeded).toBe(true);
      expect(result.views.percentage).toBe(100);
      expect(result.submissions.exceeded).toBe(true);
      expect(result.submissions.percentage).toBe(100);
    });

    it('should handle unlimited submissions', () => {
      const subscription = {
        viewsUsed: 5000,
        viewsLimit: 10000,
        submissionsUsed: 500000,
        submissionsLimit: null,
        emailsUsed: 50,
        emailsLimit: 100,
      };

      const result = subscriptionResolvers.Subscription.usage(subscription as any);

      expect(result).toEqual({
        views: {
          used: 5000,
          limit: 10000,
          unlimited: false,
          percentage: 50,
          exceeded: false,
        },
        submissions: {
          used: 500000,
          limit: null,
          unlimited: true,
          percentage: null,
          exceeded: false,
        },
        emails: {
          used: 50,
          limit: 100,
          unlimited: false,
          percentage: 50,
          exceeded: false,
        },
      });
    });

    it('should handle both unlimited views and submissions', () => {
      const subscription = {
        viewsUsed: 999999,
        viewsLimit: null,
        submissionsUsed: 999999,
        submissionsLimit: null,
        emailsUsed: 999999,
        emailsLimit: null,
      };

      const result = subscriptionResolvers.Subscription.usage(subscription as any);

      expect(result).toEqual({
        views: {
          used: 999999,
          limit: null,
          unlimited: true,
          percentage: null,
          exceeded: false,
        },
        submissions: {
          used: 999999,
          limit: null,
          unlimited: true,
          percentage: null,
          exceeded: false,
        },
        emails: {
          used: 999999,
          limit: null,
          unlimited: true,
          percentage: null,
          exceeded: false,
        },
      });
    });

    it('should calculate correct percentage for high usage', () => {
      const subscription = {
        viewsUsed: 9500,
        viewsLimit: 10000,
        submissionsUsed: 950,
        submissionsLimit: 1000,
      };

      const result = subscriptionResolvers.Subscription.usage(subscription as any);

      expect(result.views.percentage).toBe(95);
      expect(result.views.exceeded).toBe(false);
      expect(result.submissions.percentage).toBe(95);
      expect(result.submissions.exceeded).toBe(false);
    });
  });

  describe('Mutation: createAddonCheckoutSession', () => {
    const paidSubscription = { ...mockSubscription, planId: 'starter', status: 'active' };
    const addonCatalog = [
      {
        id: 'extra-submissions',
        prices: [
          { id: 'extra-submissions-usd-monthly', currency: 'USD', amount: 12, period: 'month' },
          { id: 'extra-submissions-inr-yearly', currency: 'INR', amount: 6000, period: 'year' },
        ],
      },
    ];

    beforeEach(() => {
      vi.mocked(betterAuthMiddleware.requireAuth).mockReturnValue(mockContext.auth);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(mockMember as any);
      vi.mocked(chargebeeService.getAvailableAddons).mockResolvedValue(addonCatalog as any);
      vi.mocked(prisma.subscription.findUnique).mockResolvedValue(paidSubscription as any);
    });

    const call = (args: { addonId: string; quantity: number }, ctx: any = mockContext) =>
      subscriptionResolvers.Mutation.createAddonCheckoutSession({}, args, ctx);

    it('creates a checkout for a valid add-on price on a paid plan', async () => {
      vi.mocked(chargebeeService.createAddonCheckoutHostedPage).mockResolvedValue({ url: 'https://x.chargebee.com/h', id: 'hp_1' });
      await expect(call({ addonId: 'extra-submissions', quantity: 2 })).resolves.toEqual({
        url: 'https://x.chargebee.com/h',
        hostedPageId: 'hp_1',
      });
      expect(chargebeeService.createAddonCheckoutHostedPage).toHaveBeenCalledWith('cb_sub_123', 'extra-submissions', 2);
    });

    it('availableAddons resolves each add-on\'s unit price for the org\'s currency and period', async () => {
      vi.mocked(chargebeeService.getSubscriptionBillingCycle).mockResolvedValue({ currency: 'INR', period: 'year' });
      const result: any = await subscriptionResolvers.Query.availableAddons({}, {}, mockContext);
      expect(result[0].unitPrice).toEqual(expect.objectContaining({ id: 'extra-submissions-inr-yearly', amount: 6000 }));

      vi.mocked(chargebeeService.getSubscriptionBillingCycle).mockResolvedValue({ currency: 'EUR', period: 'month' } as any);
      const none: any = await subscriptionResolvers.Query.availableAddons({}, {}, mockContext);
      expect(none[0].unitPrice).toBeNull();
    });

    it('rejects non-owners, plan prices, bad quantities, free/enterprise plans and inactive subscriptions', async () => {
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue({ ...mockMember, role: 'member' } as any);
      await expect(call({ addonId: 'extra-submissions', quantity: 1 })).rejects.toThrow(/only the organization owner/);
      vi.mocked(betterAuthMiddleware.requireOrganizationMembership).mockResolvedValue(mockMember as any);

      await expect(call({ addonId: 'starter', quantity: 1 })).rejects.toThrow('Invalid add-on');
      await expect(call({ addonId: 'extra-submissions', quantity: 0 })).rejects.toThrow(/Quantity/);
      await expect(call({ addonId: 'extra-submissions', quantity: 1.5 })).rejects.toThrow(/Quantity/);

      for (const bad of [{ planId: 'free' }, { planId: 'enterprise' }, { status: 'past_due' }]) {
        vi.mocked(prisma.subscription.findUnique).mockResolvedValue({ ...paidSubscription, ...bad } as any);
        await expect(call({ addonId: 'extra-submissions', quantity: 1 })).rejects.toThrow();
      }
      expect(chargebeeService.createAddonCheckoutHostedPage).not.toHaveBeenCalled();
    });
  });

});
