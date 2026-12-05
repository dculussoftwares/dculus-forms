import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  initializeUsageService,
  trackFormView,
  trackFormSubmission,
  reserveSubmissionSlot,
  releaseSubmissionSlot,
  checkUsageExceeded,
  getRemainingEmailQuota,
  getUsage,
  resetUsageCounters,
} from '../usageService.js';
import { PrismaClient } from '#prisma-client';
import {
  emitUsageLimitReached,
  emitUsageLimitExceeded,
  getSubscriptionEventEmitter,
} from '../events.js';
import { SubscriptionEventType } from '../types.js';
import { logger } from '../../lib/logger.js';

// The cancelled/expired floor is the Chargebee `free` plan (no hardcoded fallback).
vi.mock('../../services/chargebeeService.js', () => ({ getPlanLimits: vi.fn() }));
import { getPlanLimits } from '../../services/chargebeeService.js';
const FREE_LIMITS = { views: 10000, submissions: 1000, emails: 100, aiCredits: 200 };
beforeEach(() => {
  vi.mocked(getPlanLimits).mockReset();
  vi.mocked(getPlanLimits).mockResolvedValue(FREE_LIMITS);
});

// Mock dependencies
vi.mock('#prisma-client', () => {
  // Create mock subscription object inside vi.mock to avoid hoisting issues
  const mockSubscription = {
    findUnique: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  };

  return {
    PrismaClient: class {
      subscription = mockSubscription;
      $extends() {
        return this;
      }
    },
  };
});

// Get the mock subscription object for test assertions
const getMockSubscription = () => {
  const prisma = new PrismaClient();
  return prisma.subscription as unknown as {
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    updateMany: ReturnType<typeof vi.fn>;
  };
};

const mockSubscription = getMockSubscription();

vi.mock('../events.js', () => ({
  emitUsageLimitReached: vi.fn(),
  emitUsageLimitExceeded: vi.fn(),
  getSubscriptionEventEmitter: vi.fn(() => ({
    on: vi.fn(),
  })),
}));

vi.mock('../../lib/productAnalyticsContext.js', () => ({ trackOrgEvent: vi.fn() }));
import { trackOrgEvent } from '../../lib/productAnalyticsContext.js';

vi.mock('../../lib/logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

describe('usageService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  describe('initializeUsageService', () => {
    it('should initialize usage service and set up event listeners', () => {
      const mockEventEmitter = {
        on: vi.fn(),
      };
      vi.mocked(getSubscriptionEventEmitter).mockReturnValue(mockEventEmitter as any);

      initializeUsageService();

      expect(logger.info).toHaveBeenCalledWith(
        '[Usage Service] Initializing subscription usage service...'
      );
      expect(getSubscriptionEventEmitter).toHaveBeenCalled();
      expect(mockEventEmitter.on).toHaveBeenCalledWith(
        SubscriptionEventType.FORM_VIEWED,
        expect.any(Function)
      );
      expect(mockEventEmitter.on).toHaveBeenCalledWith(
        SubscriptionEventType.FORM_SUBMITTED,
        expect.any(Function)
      );
      expect(logger.info).toHaveBeenCalledWith(
        '[Usage Service] Subscription usage service initialized successfully'
      );
    });

    it('should handle form view events', async () => {
      const mockEventEmitter = {
        on: vi.fn(),
      };
      vi.mocked(getSubscriptionEventEmitter).mockReturnValue(mockEventEmitter as any);

      initializeUsageService();

      const formViewedHandler = mockEventEmitter.on.mock.calls.find(
        call => call[0] === SubscriptionEventType.FORM_VIEWED
      )?.[1];

      expect(formViewedHandler).toBeDefined();

      // Mock trackFormView
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 0,
        viewsLimit: 100,
      });
      mockSubscription.update.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 1,
        viewsLimit: 100,
      });

      const event = {
        type: SubscriptionEventType.FORM_VIEWED,
        organizationId: 'org-1',
        formId: 'form-1',
        timestamp: new Date(),
        data: { sessionId: 'session-1' },
      };

      await formViewedHandler(event);

      // Handler should not throw
      expect(logger.error).not.toHaveBeenCalled();
    });

    it('should handle form submission events', async () => {
      const mockEventEmitter = {
        on: vi.fn(),
      };
      vi.mocked(getSubscriptionEventEmitter).mockReturnValue(mockEventEmitter as any);

      initializeUsageService();

      const formSubmittedHandler = mockEventEmitter.on.mock.calls.find(
        call => call[0] === SubscriptionEventType.FORM_SUBMITTED
      )?.[1];

      expect(formSubmittedHandler).toBeDefined();

      // Mock trackFormSubmission
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        submissionsUsed: 0,
        submissionsLimit: 50,
      });
      mockSubscription.update.mockResolvedValue({
        organizationId: 'org-1',
        submissionsUsed: 1,
        submissionsLimit: 50,
      });

      const event = {
        type: SubscriptionEventType.FORM_SUBMITTED,
        organizationId: 'org-1',
        formId: 'form-1',
        timestamp: new Date(),
        data: { responseId: 'response-1' },
      };

      await formSubmittedHandler(event);

      // Handler should not throw
      expect(logger.error).not.toHaveBeenCalled();
    });

    it('should log errors when event handlers fail', async () => {
      const mockEventEmitter = {
        on: vi.fn(),
      };
      vi.mocked(getSubscriptionEventEmitter).mockReturnValue(mockEventEmitter as any);

      initializeUsageService();

      const formViewedHandler = mockEventEmitter.on.mock.calls.find(
        call => call[0] === SubscriptionEventType.FORM_VIEWED
      )?.[1];

      mockSubscription.findUnique.mockRejectedValue(new Error('Database error'));

      const event = {
        type: SubscriptionEventType.FORM_VIEWED,
        organizationId: 'org-1',
        formId: 'form-1',
        timestamp: new Date(),
        data: { sessionId: 'session-1' },
      };

      await formViewedHandler(event);

      expect(logger.error).toHaveBeenCalledWith(
        '[Usage Service] Error tracking form view:',
        expect.any(Error)
      );
    });
  });

  describe('trackFormView', () => {
    it('should increment views counter and check limits', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 10,
        viewsLimit: 100,
      });
      mockSubscription.update.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 11,
        viewsLimit: 100,
      });

      await trackFormView('org-1', 'form-1');

      expect(mockSubscription.findUnique).toHaveBeenCalledWith({
        where: { organizationId: 'org-1' },
      });
      expect(mockSubscription.update).toHaveBeenCalledWith({
        where: { organizationId: 'org-1' },
        data: {
          viewsUsed: {
            increment: 1,
          },
        },
      });
      expect(emitUsageLimitReached).not.toHaveBeenCalled();
      expect(emitUsageLimitExceeded).not.toHaveBeenCalled();
    });

    it('should emit warning event when approaching limit (80%)', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 79,
        viewsLimit: 100,
      });
      mockSubscription.update.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 80,
        viewsLimit: 100,
      });

      await trackFormView('org-1', 'form-1');

      expect(emitUsageLimitReached).toHaveBeenCalledWith(
        'org-1',
        'form-1',
        'views',
        80,
        100,
        80
      );
      expect(emitUsageLimitExceeded).not.toHaveBeenCalled();
    });

    it('tracks limit_reached once, on the view that crosses a threshold', async () => {
      mockSubscription.findUnique.mockResolvedValue({ organizationId: 'org-1', viewsUsed: 79, viewsLimit: 100 });
      mockSubscription.update.mockResolvedValueOnce({ organizationId: 'org-1', viewsUsed: 80, viewsLimit: 100 });
      await trackFormView('org-1', 'form-1');
      expect(trackOrgEvent).toHaveBeenCalledWith('limit_reached', 'org-1', {
        properties: { limit: 'views', percent: 80, used: 80, cap: 100, form_id: 'form-1' },
      });

      vi.mocked(trackOrgEvent).mockClear();
      mockSubscription.update.mockResolvedValueOnce({ organizationId: 'org-1', viewsUsed: 81, viewsLimit: 100 });
      await trackFormView('org-1', 'form-1');
      expect(trackOrgEvent).not.toHaveBeenCalled();

      mockSubscription.update.mockResolvedValueOnce({ organizationId: 'org-1', viewsUsed: 100, viewsLimit: 100 });
      await trackFormView('org-1', 'form-1');
      expect(trackOrgEvent).toHaveBeenCalledWith('limit_reached', 'org-1', {
        properties: expect.objectContaining({ limit: 'views', percent: 100 }),
      });
    });

    it('should emit exceeded event when over limit', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 100,
        viewsLimit: 100,
      });
      mockSubscription.update.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 101,
        viewsLimit: 100,
      });

      await trackFormView('org-1', 'form-1');

      expect(emitUsageLimitExceeded).toHaveBeenCalledWith('org-1', 'form-1', 'views', 101, 100);
      expect(emitUsageLimitReached).not.toHaveBeenCalled();
    });

    it('should not check limits when viewsLimit is null (unlimited)', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 1000,
        viewsLimit: null,
      });
      mockSubscription.update.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 1001,
        viewsLimit: null,
      });

      await trackFormView('org-1', 'form-1');

      expect(emitUsageLimitReached).not.toHaveBeenCalled();
      expect(emitUsageLimitExceeded).not.toHaveBeenCalled();
    });

    it('should log warning and return early when subscription not found', async () => {
      mockSubscription.findUnique.mockResolvedValue(null);

      await trackFormView('org-1', 'form-1');

      expect(logger.warn).toHaveBeenCalledWith(
        '[Usage Service] No subscription found for organization:',
        'org-1'
      );
      expect(mockSubscription.update).not.toHaveBeenCalled();
    });

    it('should emit warning at exactly 80% usage', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 39,
        viewsLimit: 50,
      });
      mockSubscription.update.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 40,
        viewsLimit: 50,
      });

      await trackFormView('org-1', 'form-1');

      expect(emitUsageLimitReached).toHaveBeenCalledWith('org-1', 'form-1', 'views', 40, 50, 80);
    });

    it('should emit warning above 80% usage', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 89,
        viewsLimit: 100,
      });
      mockSubscription.update.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 90,
        viewsLimit: 100,
      });

      await trackFormView('org-1', 'form-1');

      expect(emitUsageLimitReached).toHaveBeenCalledWith('org-1', 'form-1', 'views', 90, 100, 90);
    });
  });

  describe('trackFormSubmission', () => {
    it('should only read the subscription and never increment the counter', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        submissionsUsed: 6,
        submissionsLimit: 50,
      });

      await trackFormSubmission('org-1', 'form-1');

      expect(mockSubscription.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { organizationId: 'org-1' } })
      );
      expect(mockSubscription.update).not.toHaveBeenCalled();
      expect(mockSubscription.updateMany).not.toHaveBeenCalled();
    });

    it('should emit warning when approaching submissions limit', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        submissionsUsed: 40,
        submissionsLimit: 50,
      });

      await trackFormSubmission('org-1', 'form-1');

      expect(emitUsageLimitReached).toHaveBeenCalledWith(
        'org-1',
        'form-1',
        'submissions',
        40,
        50,
        80
      );
    });

    it('should emit exceeded event when over submissions limit', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        submissionsUsed: 51,
        submissionsLimit: 50,
      });

      await trackFormSubmission('org-1', 'form-1');

      expect(emitUsageLimitExceeded).toHaveBeenCalledWith(
        'org-1',
        'form-1',
        'submissions',
        51,
        50
      );
    });

    it('should not check limits when submissionsLimit is null', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        submissionsUsed: 501,
        submissionsLimit: null,
      });

      await trackFormSubmission('org-1', 'form-1');

      expect(emitUsageLimitReached).not.toHaveBeenCalled();
      expect(emitUsageLimitExceeded).not.toHaveBeenCalled();
    });

    it('should log warning and return early when subscription not found', async () => {
      mockSubscription.findUnique.mockResolvedValue(null);

      await trackFormSubmission('org-1', 'form-1');

      expect(logger.warn).toHaveBeenCalledWith(
        '[Usage Service] No subscription found for organization:',
        'org-1'
      );
      expect(mockSubscription.update).not.toHaveBeenCalled();
    });
  });

  describe('reserveSubmissionSlot', () => {
    it('should not track when the organization has no subscription', async () => {
      mockSubscription.findUnique.mockResolvedValue(null);

      await expect(reserveSubmissionSlot('org-1')).resolves.toEqual({ tracked: false });
      expect(mockSubscription.updateMany).not.toHaveBeenCalled();
    });

    it('should reserve atomically with a conditional update against the plan limit', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        status: 'active',
        submissionsUsed: 5,
        submissionsLimit: 50,
      });
      mockSubscription.updateMany.mockResolvedValue({ count: 1 });

      await expect(reserveSubmissionSlot('org-1')).resolves.toEqual({ tracked: true });
      expect(mockSubscription.updateMany).toHaveBeenCalledWith({
        where: { organizationId: 'org-1', submissionsUsed: { lt: 50 } },
        data: { submissionsUsed: { increment: 1 } },
      });
    });

    it('should reject when the conditional update changes no rows (limit reached)', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        status: 'active',
        submissionsUsed: 50,
        submissionsLimit: 50,
      });
      mockSubscription.updateMany.mockResolvedValue({ count: 0 });

      await expect(reserveSubmissionSlot('org-1')).rejects.toThrow(
        'Form submission limit exceeded for this organization subscription plan'
      );
    });

    it('should reject past_due subscriptions without touching the counter', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        status: 'past_due',
        submissionsUsed: 1,
        submissionsLimit: 50,
      });

      await expect(reserveSubmissionSlot('org-1')).rejects.toThrow(
        'Form submission limit exceeded'
      );
      expect(mockSubscription.updateMany).not.toHaveBeenCalled();
    });

    it('should fall back to the free plan limit for cancelled subscriptions', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        status: 'cancelled',
        submissionsUsed: 5,
        submissionsLimit: 100000,
      });
      mockSubscription.updateMany.mockResolvedValue({ count: 1 });

      await reserveSubmissionSlot('org-1');

      const where = mockSubscription.updateMany.mock.calls[0][0].where;
      expect(where.submissionsUsed.lt).toBeLessThan(100000);
    });

    it('should not cap unlimited plans', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        status: 'active',
        submissionsUsed: 5,
        submissionsLimit: null,
      });
      mockSubscription.updateMany.mockResolvedValue({ count: 1 });

      await reserveSubmissionSlot('org-1');

      expect(mockSubscription.updateMany).toHaveBeenCalledWith({
        where: { organizationId: 'org-1' },
        data: { submissionsUsed: { increment: 1 } },
      });
    });
  });

  describe('releaseSubmissionSlot', () => {
    it('should decrement the counter without going below zero', async () => {
      mockSubscription.updateMany.mockResolvedValue({ count: 1 });

      await releaseSubmissionSlot('org-1');

      expect(mockSubscription.updateMany).toHaveBeenCalledWith({
        where: { organizationId: 'org-1', submissionsUsed: { gt: 0 } },
        data: { submissionsUsed: { decrement: 1 } },
      });
    });

    it('should swallow and log database errors', async () => {
      mockSubscription.updateMany.mockRejectedValue(new Error('db down'));

      await expect(releaseSubmissionSlot('org-1')).resolves.toBeUndefined();
      expect(logger.error).toHaveBeenCalled();
    });
  });

  describe('checkUsageExceeded', () => {
    it('should return false for both when no subscription exists', async () => {
      mockSubscription.findUnique.mockResolvedValue(null);

      const result = await checkUsageExceeded('org-1');

      expect(result).toEqual({
        viewsExceeded: false,
        submissionsExceeded: false,
        emailsExceeded: false,
      });
    });

    it('should return false when usage is within limits', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 50,
        viewsLimit: 100,
        submissionsUsed: 20,
        submissionsLimit: 50,
      });

      const result = await checkUsageExceeded('org-1');

      expect(result).toEqual({
        viewsExceeded: false,
        submissionsExceeded: false,
        emailsExceeded: false,
      });
    });

    it('should return true for views when at limit', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 100,
        viewsLimit: 100,
        submissionsUsed: 20,
        submissionsLimit: 50,
      });

      const result = await checkUsageExceeded('org-1');

      expect(result).toEqual({
        viewsExceeded: true,
        submissionsExceeded: false,
        emailsExceeded: false,
      });
    });

    it('should return true for views when exceeded', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 101,
        viewsLimit: 100,
        submissionsUsed: 20,
        submissionsLimit: 50,
      });

      const result = await checkUsageExceeded('org-1');

      expect(result).toEqual({
        viewsExceeded: true,
        submissionsExceeded: false,
        emailsExceeded: false,
      });
    });

    it('should return true for submissions when at limit', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 50,
        viewsLimit: 100,
        submissionsUsed: 50,
        submissionsLimit: 50,
      });

      const result = await checkUsageExceeded('org-1');

      expect(result).toEqual({
        viewsExceeded: false,
        submissionsExceeded: true,
        emailsExceeded: false,
      });
    });

    it('should return true for both when both exceeded', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 150,
        viewsLimit: 100,
        submissionsUsed: 75,
        submissionsLimit: 50,
      });

      const result = await checkUsageExceeded('org-1');

      expect(result).toEqual({
        viewsExceeded: true,
        submissionsExceeded: true,
        emailsExceeded: false,
      });
    });

    it('should return false when limits are null (unlimited)', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 1000,
        viewsLimit: null,
        submissionsUsed: 500,
        submissionsLimit: null,
      });

      const result = await checkUsageExceeded('org-1');

      expect(result).toEqual({
        viewsExceeded: false,
        submissionsExceeded: false,
        emailsExceeded: false,
      });
    });

    it('should handle mixed null and numeric limits', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 1000,
        viewsLimit: null,
        submissionsUsed: 60,
        submissionsLimit: 50,
      });

      const result = await checkUsageExceeded('org-1');

      expect(result).toEqual({
        viewsExceeded: false,
        submissionsExceeded: true,
        emailsExceeded: false,
      });
    });

    it('should block both views and submissions for a past_due org regardless of usage', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 0,
        viewsLimit: null,
        submissionsUsed: 0,
        submissionsLimit: null,
        status: 'past_due',
      });

      const result = await checkUsageExceeded('org-1');

      expect(result).toEqual({
        viewsExceeded: true,
        submissionsExceeded: true,
        emailsExceeded: true,
      });
    });

    it('should fall back to the free plan limits for a cancelled org instead of its retained paid limits', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 500,
        viewsLimit: null, // retained "advanced" unlimited views from before cancellation
        submissionsUsed: 1500, // over the free plan's 1000 submissions allowance
        submissionsLimit: 100000, // retained "advanced" limit from before cancellation
        status: 'cancelled',
      });

      const result = await checkUsageExceeded('org-1');

      expect(result).toEqual({
        viewsExceeded: false, // free plan's views limit (10000) not yet reached
        submissionsExceeded: true, // free plan's submissions limit (1000) exceeded
        emailsExceeded: false,
      });
    });

    it('fails closed for a cancelled org when Chargebee cannot supply the free plan limits', async () => {
      vi.mocked(getPlanLimits).mockRejectedValue(new Error('chargebee down'));
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 0,
        viewsLimit: null,
        submissionsUsed: 0,
        submissionsLimit: 100000,
        emailsUsed: 0,
        emailsLimit: null,
        status: 'cancelled',
      });

      expect(await checkUsageExceeded('org-1')).toEqual({
        viewsExceeded: true,
        submissionsExceeded: true,
        emailsExceeded: true,
      });
    });

    it('should fall back to the free plan limits for an expired org', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 15000, // over the free plan's 10000 views allowance
        viewsLimit: null,
        submissionsUsed: 5,
        submissionsLimit: 10000,
        status: 'expired',
      });

      const result = await checkUsageExceeded('org-1');

      expect(result).toEqual({
        viewsExceeded: true,
        submissionsExceeded: false,
        emailsExceeded: false,
      });
    });

    it('should leave an active paid org unaffected by the cancelled/expired fallback', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 5000,
        viewsLimit: null,
        submissionsUsed: 50000,
        submissionsLimit: 100000,
        status: 'active',
      });

      const result = await checkUsageExceeded('org-1');

      expect(result).toEqual({
        viewsExceeded: false,
        submissionsExceeded: false,
        emailsExceeded: false,
      });
    });
  });

  describe('getRemainingEmailQuota', () => {
    it('should return unlimited remaining when no subscription exists', async () => {
      mockSubscription.findUnique.mockResolvedValue(null);

      const result = await getRemainingEmailQuota('org-1');

      expect(result).toEqual({ remaining: null, exceeded: false });
    });

    it('should return the remaining count when under the limit', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        emailsUsed: 4990,
        emailsLimit: 5000,
        status: 'active',
      });

      const result = await getRemainingEmailQuota('org-1');

      expect(result).toEqual({ remaining: 10, exceeded: false });
    });

    it('should return remaining 0 and exceeded true when already at the limit', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        emailsUsed: 5000,
        emailsLimit: 5000,
        status: 'active',
      });

      const result = await getRemainingEmailQuota('org-1');

      expect(result).toEqual({ remaining: 0, exceeded: true });
    });

    it('should return unlimited remaining when emailsLimit is null', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        emailsUsed: 999999,
        emailsLimit: null,
        status: 'active',
      });

      const result = await getRemainingEmailQuota('org-1');

      expect(result).toEqual({ remaining: null, exceeded: false });
    });

    it('should block a past_due org entirely regardless of usage', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        emailsUsed: 0,
        emailsLimit: null,
        status: 'past_due',
      });

      const result = await getRemainingEmailQuota('org-1');

      expect(result).toEqual({ remaining: 0, exceeded: true });
    });

    it('should fall back to the free plan email limit for a cancelled org instead of its retained paid limit', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        emailsUsed: 150, // over the free plan's 100 emails allowance
        emailsLimit: 5000, // retained paid-tier limit from before cancellation
        status: 'cancelled',
      });

      const result = await getRemainingEmailQuota('org-1');

      expect(result).toEqual({ remaining: 0, exceeded: true });
    });
  });

  describe('getUsage', () => {
    it('should return null when subscription not found', async () => {
      mockSubscription.findUnique.mockResolvedValue(null);

      const result = await getUsage('org-1');

      expect(result).toBeNull();
    });

    it('should return usage details with numeric limits', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 75,
        viewsLimit: 100,
        submissionsUsed: 30,
        submissionsLimit: 50,
        emailsUsed: 10,
        emailsLimit: 20,
        planId: 'plan-standard',
        status: 'active',
      });

      const result = await getUsage('org-1');

      expect(result).toEqual({
        views: {
          used: 75,
          limit: 100,
          unlimited: false,
        },
        submissions: {
          used: 30,
          limit: 50,
          unlimited: false,
        },
        emails: {
          used: 10,
          limit: 20,
          unlimited: false,
        },
        planId: 'plan-standard',
        status: 'active',
      });
    });

    it('should return usage details with unlimited views', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 1000,
        viewsLimit: null,
        submissionsUsed: 30,
        submissionsLimit: 50,
        emailsUsed: 10,
        emailsLimit: 20,
        planId: 'plan-premium',
        status: 'active',
      });

      const result = await getUsage('org-1');

      expect(result).toEqual({
        views: {
          used: 1000,
          limit: null,
          unlimited: true,
        },
        submissions: {
          used: 30,
          limit: 50,
          unlimited: false,
        },
        emails: {
          used: 10,
          limit: 20,
          unlimited: false,
        },
        planId: 'plan-premium',
        status: 'active',
      });
    });

    it('should return usage details with unlimited submissions', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 75,
        viewsLimit: 100,
        submissionsUsed: 500,
        submissionsLimit: null,
        emailsUsed: 10,
        emailsLimit: 20,
        planId: 'plan-premium',
        status: 'active',
      });

      const result = await getUsage('org-1');

      expect(result).toEqual({
        views: {
          used: 75,
          limit: 100,
          unlimited: false,
        },
        submissions: {
          used: 500,
          limit: null,
          unlimited: true,
        },
        emails: {
          used: 10,
          limit: 20,
          unlimited: false,
        },
        planId: 'plan-premium',
        status: 'active',
      });
    });

    it('should return usage details with both unlimited', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 5000,
        viewsLimit: null,
        submissionsUsed: 2000,
        submissionsLimit: null,
        emailsUsed: 200,
        emailsLimit: null,
        planId: 'plan-enterprise',
        status: 'active',
      });

      const result = await getUsage('org-1');

      expect(result).toEqual({
        views: {
          used: 5000,
          limit: null,
          unlimited: true,
        },
        submissions: {
          used: 2000,
          limit: null,
          unlimited: true,
        },
        emails: {
          used: 200,
          limit: null,
          unlimited: true,
        },
        planId: 'plan-enterprise',
        status: 'active',
      });
    });

    it('should handle zero usage', async () => {
      mockSubscription.findUnique.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 0,
        viewsLimit: 100,
        submissionsUsed: 0,
        submissionsLimit: 50,
        emailsUsed: 0,
        emailsLimit: 20,
        planId: 'plan-free',
        status: 'active',
      });

      const result = await getUsage('org-1');

      expect(result).toEqual({
        views: {
          used: 0,
          limit: 100,
          unlimited: false,
        },
        submissions: {
          used: 0,
          limit: 50,
          unlimited: false,
        },
        emails: {
          used: 0,
          limit: 20,
          unlimited: false,
        },
        planId: 'plan-free',
        status: 'active',
      });
    });
  });

  describe('resetUsageCounters', () => {
    it('should reset usage counters and update billing period', async () => {
      const periodStart = new Date('2024-04-01T00:00:00Z');
      const periodEnd = new Date('2024-05-01T00:00:00Z');

      mockSubscription.update.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 0,
        submissionsUsed: 0,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
      });

      await resetUsageCounters('org-1', periodStart, periodEnd);

      expect(mockSubscription.update).toHaveBeenCalledWith({
        where: { organizationId: 'org-1' },
        data: {
          viewsUsed: 0,
          submissionsUsed: 0,
          emailsUsed: 0,
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
        },
      });
      expect(logger.info).toHaveBeenCalledWith(
        '[Usage Service] Usage counters reset for organization:',
        'org-1'
      );
    });

    it('should reset counters for multiple organizations independently', async () => {
      const periodStart = new Date('2024-04-01T00:00:00Z');
      const periodEnd = new Date('2024-05-01T00:00:00Z');

      mockSubscription.update.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 0,
        submissionsUsed: 0,
      });

      await resetUsageCounters('org-1', periodStart, periodEnd);
      await resetUsageCounters('org-2', periodStart, periodEnd);

      expect(mockSubscription.update).toHaveBeenCalledTimes(2);
      expect(mockSubscription.update).toHaveBeenNthCalledWith(1, {
        where: { organizationId: 'org-1' },
        data: expect.any(Object),
      });
      expect(mockSubscription.update).toHaveBeenNthCalledWith(2, {
        where: { organizationId: 'org-2' },
        data: expect.any(Object),
      });
    });

    it('should handle different billing period dates', async () => {
      const periodStart = new Date('2024-06-15T00:00:00Z');
      const periodEnd = new Date('2024-07-15T00:00:00Z');

      mockSubscription.update.mockResolvedValue({
        organizationId: 'org-1',
        viewsUsed: 0,
        submissionsUsed: 0,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
      });

      await resetUsageCounters('org-1', periodStart, periodEnd);

      expect(mockSubscription.update).toHaveBeenCalledWith({
        where: { organizationId: 'org-1' },
        data: {
          viewsUsed: 0,
          submissionsUsed: 0,
          emailsUsed: 0,
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
        },
      });
    });
  });
});
