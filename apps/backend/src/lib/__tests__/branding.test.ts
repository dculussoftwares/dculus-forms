import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../repositories/subscriptionRepository.js', () => ({
  subscriptionRepository: { findUnique: vi.fn() },
}));

import { subscriptionRepository } from '../../repositories/subscriptionRepository.js';
import { shouldShowBranding } from '../branding.js';

const findUnique = vi.mocked(subscriptionRepository.findUnique) as unknown as ReturnType<typeof vi.fn>;

describe('shouldShowBranding', () => {
  beforeEach(() => {
    delete process.env.DCULUS_EDITION;
    findUnique.mockReset();
  });
  afterEach(() => {
    delete process.env.DCULUS_EDITION;
  });

  it('shows the banner for free-plan organizations', async () => {
    findUnique.mockResolvedValue({ planId: 'free' });
    expect(await shouldShowBranding('org-1')).toBe(true);
  });

  it.each(['starter', 'standard', 'professional', 'premium', 'enterprise'])('hides it on %s', async (planId) => {
    findUnique.mockResolvedValue({ planId });
    expect(await shouldShowBranding('org-1')).toBe(false);
  });

  it('hides it when there is no subscription row', async () => {
    findUnique.mockResolvedValue(null);
    expect(await shouldShowBranding('org-1')).toBe(false);
  });

  it('hides it when the lookup fails', async () => {
    findUnique.mockRejectedValue(new Error('db down'));
    expect(await shouldShowBranding('org-1')).toBe(false);
  });

  it('never shows it on self-hosted, without touching the database', async () => {
    process.env.DCULUS_EDITION = 'selfhosted';
    findUnique.mockResolvedValue({ planId: 'free' });
    expect(await shouldShowBranding('org-1')).toBe(false);
    expect(findUnique).not.toHaveBeenCalled();
  });
});
