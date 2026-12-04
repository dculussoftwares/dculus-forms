import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../chargebeeService.js', () => ({
  createChargebeeCustomer: vi.fn().mockResolvedValue('cust_1'),
  createFreeSubscription: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../repositories/index.js', () => ({
  subscriptionRepository: { createSubscription: vi.fn().mockResolvedValue({}) },
}));

import { createChargebeeCustomer, createFreeSubscription } from '../chargebeeService.js';
import { subscriptionRepository } from '../../repositories/index.js';
import { provisionOrganizationSubscription } from '../subscriptionProvisioning.js';

const params = { organizationId: 'org_1', organizationName: 'Acme', ownerEmail: 'owner@example.com' };

describe('provisionOrganizationSubscription', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    delete process.env.DCULUS_EDITION;
  });

  it('cloud: creates a Chargebee customer and the free subscription, as before', async () => {
    await provisionOrganizationSubscription(params);
    expect(createChargebeeCustomer).toHaveBeenCalledWith('org_1', 'Acme', 'owner@example.com');
    expect(createFreeSubscription).toHaveBeenCalledWith('org_1', 'cust_1');
    expect(subscriptionRepository.createSubscription).not.toHaveBeenCalled();
  });

  it('selfhosted: writes an unlimited local row and never calls Chargebee', async () => {
    process.env.DCULUS_EDITION = 'selfhosted';
    await provisionOrganizationSubscription(params);
    expect(createChargebeeCustomer).not.toHaveBeenCalled();
    expect(createFreeSubscription).not.toHaveBeenCalled();
    expect(subscriptionRepository.createSubscription).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org_1',
        planId: 'selfhosted',
        status: 'active',
        chargebeeSubscriptionId: null,
        viewsLimit: null,
        submissionsLimit: null,
        emailsLimit: null,
        aiCreditsLimit: null,
      })
    );
  });
});
