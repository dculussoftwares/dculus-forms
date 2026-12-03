import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/chargebeeService.js', () => ({ getPlanLimits: vi.fn() }));
vi.mock('../../repositories/subscriptionRepository.js', () => ({
  subscriptionRepository: {
    findByOrganizationPublic: vi.fn(),
    reserveSubmissionSlot: vi.fn(),
  },
}));

import { getPlanLimits } from '../../services/chargebeeService.js';
import { subscriptionRepository } from '../../repositories/subscriptionRepository.js';
import { checkUsageExceeded, getRemainingEmailQuota, reserveSubmissionSlot } from '../usageService.js';

const repo = vi.mocked(subscriptionRepository);

const exhausted = {
  organizationId: 'org-1',
  planId: 'free',
  status: 'past_due',
  viewsUsed: 500,
  viewsLimit: 100,
  submissionsUsed: 500,
  submissionsLimit: 100,
  emailsUsed: 500,
  emailsLimit: 100,
};

const ALL_BLOCKED = { viewsExceeded: true, submissionsExceeded: true, emailsExceeded: true };
const NONE_BLOCKED = { viewsExceeded: false, submissionsExceeded: false, emailsExceeded: false };

describe('usage enforcement by edition', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Cloud unless a nested block says otherwise, whatever the process inherited.
    vi.stubEnv('DCULUS_EDITION', '');
    repo.findByOrganizationPublic.mockResolvedValue(exhausted as never);
    repo.reserveSubmissionSlot.mockResolvedValue({ count: 1 } as never);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('cloud (default)', () => {
    it('still blocks an exhausted, past-due org', async () => {
      await expect(checkUsageExceeded('org-1')).resolves.toEqual(ALL_BLOCKED);
      await expect(reserveSubmissionSlot('org-1')).rejects.toThrow(/limit exceeded/);
      await expect(getRemainingEmailQuota('org-1')).resolves.toEqual({ remaining: 0, exceeded: true });
    });

    it('still fails closed for a cancelled org when Chargebee is unavailable', async () => {
      vi.mocked(getPlanLimits).mockRejectedValue(new Error('chargebee down'));
      repo.findByOrganizationPublic.mockResolvedValue({ ...exhausted, status: 'cancelled' } as never);
      await expect(checkUsageExceeded('org-1')).resolves.toEqual(ALL_BLOCKED);
    });
  });

  describe('selfhosted', () => {
    beforeEach(() => {
      vi.stubEnv('DCULUS_EDITION', 'selfhosted');
    });

    it('never reports a limit as exceeded and never asks Chargebee', async () => {
      await expect(checkUsageExceeded('org-1')).resolves.toEqual(NONE_BLOCKED);
      expect(getPlanLimits).not.toHaveBeenCalled();
    });

    it('has no email quota', async () => {
      await expect(getRemainingEmailQuota('org-1')).resolves.toEqual({ remaining: null, exceeded: false });
    });

    it('counts a submission without capping it', async () => {
      await expect(reserveSubmissionSlot('org-1')).resolves.toEqual({ tracked: true });
      expect(repo.reserveSubmissionSlot).toHaveBeenCalledWith('org-1', null);
    });
  });
});
