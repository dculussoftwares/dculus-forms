import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../prisma.js', () => ({
  prisma: {
    form: { count: vi.fn() },
    member: { findMany: vi.fn() },
    subscription: { findUnique: vi.fn() },
    organization: { deleteMany: vi.fn() },
  },
}));
vi.mock('../../services/chargebeeService.js', () => ({
  cancelSubscriptionImmediately: vi.fn(),
}));
vi.mock('@sentry/node', () => ({ captureException: vi.fn() }));

import { prisma } from '../prisma.js';
import { cancelSubscriptionImmediately } from '../../services/chargebeeService.js';
import * as Sentry from '@sentry/node';
import {
  assertUserCanBeDeleted,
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

describe('assertUserCanBeDeleted', () => {
  beforeEach(() => {
    vi.mocked(prisma.member.findMany).mockReset();
    vi.mocked(prisma.form.count).mockReset();
  });

  it('refuses on owned forms before looking at organizations', async () => {
    vi.mocked(prisma.form.count).mockResolvedValue(1);
    await expect(assertUserCanBeDeleted('u1')).rejects.toThrow(/owns 1 form/);
    expect(prisma.member.findMany).not.toHaveBeenCalled();
  });

  it('returns the organizations to delete with the user', async () => {
    vi.mocked(prisma.form.count).mockResolvedValue(0);
    vi.mocked(prisma.member.findMany)
      .mockResolvedValueOnce([membership('solo', 'owner')] as any)
      .mockResolvedValueOnce([]);
    await expect(assertUserCanBeDeleted('u1')).resolves.toEqual(['solo']);
  });
});

describe('deleteSoloOrganizations', () => {
  beforeEach(() => {
    vi.mocked(prisma.subscription.findUnique).mockReset();
    vi.mocked(prisma.organization.deleteMany).mockReset();
    vi.mocked(cancelSubscriptionImmediately).mockReset();
    vi.mocked(Sentry.captureException).mockReset();
  });

  it('deletes the organization only while it is still empty, then cancels its subscription', async () => {
    vi.mocked(prisma.subscription.findUnique).mockResolvedValue({ chargebeeSubscriptionId: 'sub_1' } as any);
    vi.mocked(prisma.organization.deleteMany).mockResolvedValue({ count: 1 });
    await deleteSoloOrganizations(['solo']);
    expect(prisma.organization.deleteMany).toHaveBeenCalledWith({
      where: { id: 'solo', members: { none: {} }, forms: { none: {} } },
    });
    expect(cancelSubscriptionImmediately).toHaveBeenCalledWith('sub_1');
    expect(vi.mocked(prisma.organization.deleteMany).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(cancelSubscriptionImmediately).mock.invocationCallOrder[0]);
  });

  it('keeps an organization that gained members or forms, and leaves its subscription alone', async () => {
    vi.mocked(prisma.subscription.findUnique).mockResolvedValue({ chargebeeSubscriptionId: 'sub_1' } as any);
    vi.mocked(prisma.organization.deleteMany).mockResolvedValue({ count: 0 });
    await deleteSoloOrganizations(['solo']);
    expect(cancelSubscriptionImmediately).not.toHaveBeenCalled();
  });

  it('reports a failed cancellation instead of throwing, and carries on', async () => {
    vi.mocked(prisma.subscription.findUnique).mockResolvedValue({ chargebeeSubscriptionId: 'sub_1' } as any);
    vi.mocked(prisma.organization.deleteMany).mockResolvedValue({ count: 1 });
    vi.mocked(cancelSubscriptionImmediately).mockRejectedValueOnce(new Error('Chargebee down'));
    await expect(deleteSoloOrganizations(['a', 'b'])).resolves.toBeUndefined();
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    expect(prisma.organization.deleteMany).toHaveBeenCalledTimes(2);
  });

  it('deletes an organization that has no Chargebee subscription', async () => {
    vi.mocked(prisma.subscription.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.organization.deleteMany).mockResolvedValue({ count: 1 });
    await deleteSoloOrganizations(['solo']);
    expect(cancelSubscriptionImmediately).not.toHaveBeenCalled();
  });
});
