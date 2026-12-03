import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../prisma.js', () => ({
  prisma: {
    form: { count: vi.fn() },
    member: { findMany: vi.fn() },
    subscription: { findUnique: vi.fn() },
    organization: { delete: vi.fn() },
  },
}));
vi.mock('../../services/chargebeeService.js', () => ({
  cancelSubscriptionImmediately: vi.fn(),
}));

import { prisma } from '../prisma.js';
import { cancelSubscriptionImmediately } from '../../services/chargebeeService.js';
import {
  assertUserOwnsNoForms,
  deleteSoloOrganizations,
  planUserOrganizationCleanup,
} from '../userDeletionGuard.js';

const membership = (organizationId: string, role: string, name = organizationId) => ({
  organizationId,
  role,
  organization: { name },
});

describe('assertUserOwnsNoForms', () => {
  beforeEach(() => vi.mocked(prisma.form.count).mockReset());

  it('allows deletion when the user owns no forms', async () => {
    vi.mocked(prisma.form.count).mockResolvedValue(0);
    await expect(assertUserOwnsNoForms('u1')).resolves.toBeUndefined();
    expect(prisma.form.count).toHaveBeenCalledWith({ where: { createdById: 'u1' } });
  });

  it('refuses deletion while the user still owns forms', async () => {
    vi.mocked(prisma.form.count).mockResolvedValue(3);
    await expect(assertUserOwnsNoForms('u1')).rejects.toThrow(/owns 3 forms/);
  });

  it('uses the singular for one form', async () => {
    vi.mocked(prisma.form.count).mockResolvedValue(1);
    await expect(assertUserOwnsNoForms('u1')).rejects.toThrow(/owns 1 form\./);
  });
});

describe('planUserOrganizationCleanup', () => {
  beforeEach(() => {
    vi.mocked(prisma.member.findMany).mockReset();
    vi.mocked(prisma.form.count).mockReset();
  });

  it('returns organizations where the user is the only member and that hold no forms', async () => {
    vi.mocked(prisma.member.findMany)
      .mockResolvedValueOnce([membership('solo', 'owner')] as any)
      .mockResolvedValueOnce([]);
    vi.mocked(prisma.form.count).mockResolvedValue(0);
    await expect(planUserOrganizationCleanup('u1')).resolves.toEqual(['solo']);
    expect(prisma.form.count).toHaveBeenCalledWith({ where: { organizationId: 'solo' } });
  });

  it('refuses to delete a last-member organization that still holds forms', async () => {
    vi.mocked(prisma.member.findMany)
      .mockResolvedValueOnce([membership('solo', 'owner', 'Acme')] as any)
      .mockResolvedValueOnce([]);
    vi.mocked(prisma.form.count).mockResolvedValue(2);
    await expect(planUserOrganizationCleanup('u1')).rejects.toThrow(/"Acme" still has 2 forms/);
  });

  it('refuses when the user is the only owner of an organization with other members', async () => {
    vi.mocked(prisma.member.findMany)
      .mockResolvedValueOnce([membership('team', 'owner', 'Team')] as any)
      .mockResolvedValueOnce([{ role: 'member' }] as any);
    await expect(planUserOrganizationCleanup('u1')).rejects.toThrow(/only owner of "Team"/);
  });

  it('keeps organizations that have another owner, or where the user is only a member', async () => {
    vi.mocked(prisma.member.findMany)
      .mockResolvedValueOnce([membership('co-owned', 'owner'), membership('joined', 'member')] as any)
      .mockResolvedValueOnce([{ role: 'owner' }] as any)
      .mockResolvedValueOnce([{ role: 'member' }] as any);
    await expect(planUserOrganizationCleanup('u1')).resolves.toEqual([]);
  });
});

describe('deleteSoloOrganizations', () => {
  beforeEach(() => {
    vi.mocked(prisma.subscription.findUnique).mockReset();
    vi.mocked(prisma.organization.delete).mockReset();
    vi.mocked(cancelSubscriptionImmediately).mockReset();
  });

  it('cancels the Chargebee subscription before deleting the organization', async () => {
    vi.mocked(prisma.subscription.findUnique).mockResolvedValue({ chargebeeSubscriptionId: 'sub_1' } as any);
    await deleteSoloOrganizations(['solo']);
    expect(cancelSubscriptionImmediately).toHaveBeenCalledWith('sub_1');
    expect(prisma.organization.delete).toHaveBeenCalledWith({ where: { id: 'solo' } });
    expect(vi.mocked(cancelSubscriptionImmediately).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(prisma.organization.delete).mock.invocationCallOrder[0]);
  });

  it('keeps the organization when cancelling fails', async () => {
    vi.mocked(prisma.subscription.findUnique).mockResolvedValue({ chargebeeSubscriptionId: 'sub_1' } as any);
    vi.mocked(cancelSubscriptionImmediately).mockRejectedValue(new Error('Chargebee down'));
    await expect(deleteSoloOrganizations(['solo'])).rejects.toThrow('Chargebee down');
    expect(prisma.organization.delete).not.toHaveBeenCalled();
  });

  it('deletes an organization that has no Chargebee subscription', async () => {
    vi.mocked(prisma.subscription.findUnique).mockResolvedValue(null);
    await deleteSoloOrganizations(['solo']);
    expect(cancelSubscriptionImmediately).not.toHaveBeenCalled();
    expect(prisma.organization.delete).toHaveBeenCalledWith({ where: { id: 'solo' } });
  });
});
