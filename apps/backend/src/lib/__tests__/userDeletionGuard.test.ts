import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../prisma.js', () => ({
  prisma: {
    form: { count: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
    member: { findMany: vi.fn() },
    subscription: { findUnique: vi.fn(), findMany: vi.fn() },
    organization: { deleteMany: vi.fn() },
    collaborativeDocument: { deleteMany: vi.fn() },
    $transaction: vi.fn(),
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
  checkUserDeletion,
  clearUserDeletionBlockers,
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

describe('checkUserDeletion', () => {
  beforeEach(() => {
    vi.mocked(prisma.member.findMany).mockReset();
    vi.mocked(prisma.form.count).mockReset();
  });

  it('reports the refusal and what a force delete would remove', async () => {
    // assertUserCanBeDeleted: owns forms -> refused before memberships are read.
    vi.mocked(prisma.form.count).mockResolvedValueOnce(12);
    vi.mocked(prisma.member.findMany)
      .mockResolvedValueOnce([membership('team', 'owner', 'Team'), membership('shared', 'member', 'Shared')] as any)
      .mockResolvedValueOnce([{ role: 'member' }] as any) // team: only owner
      .mockResolvedValueOnce([{ role: 'owner' }] as any); // shared: has an owner
    vi.mocked(prisma.form.count).mockResolvedValueOnce(12).mockResolvedValueOnce(20);

    await expect(checkUserDeletion('u1')).resolves.toEqual({
      ownedFormCount: 12,
      refusal: 'This user still owns 12 forms. Transfer or delete the forms before deleting the user.',
      forceDeletedFormCount: 20,
      forceDeletedOrganizations: ['Team'],
    });
    expect(prisma.form.count).toHaveBeenLastCalledWith({
      where: { OR: [{ createdById: 'u1' }, { organizationId: { in: ['team'] } }] },
    });
  });

  it('has no refusal when the user can be deleted as is', async () => {
    vi.mocked(prisma.form.count).mockResolvedValue(0);
    vi.mocked(prisma.member.findMany).mockResolvedValue([]);
    const check = await checkUserDeletion('u1');
    expect(check.refusal).toBeNull();
    expect(check.forceDeletedOrganizations).toEqual([]);
  });

  it('fails instead of offering force delete when the check itself errors', async () => {
    vi.mocked(prisma.form.count).mockRejectedValueOnce(new Error('connection lost'));
    await expect(checkUserDeletion('u1')).rejects.toThrow('connection lost');
  });
});

describe('clearUserDeletionBlockers', () => {
  beforeEach(() => {
    vi.mocked(prisma.member.findMany).mockReset();
    vi.mocked(prisma.form.findMany).mockReset();
    vi.mocked(prisma.subscription.findMany).mockReset();
    vi.mocked(prisma.$transaction).mockReset().mockResolvedValue([] as any);
    vi.mocked(cancelSubscriptionImmediately).mockReset();
    vi.mocked(Sentry.captureException).mockReset();
  });

  it('deletes owned forms and solely owned organizations, then cancels their subscriptions', async () => {
    vi.mocked(prisma.member.findMany)
      .mockResolvedValueOnce([membership('team', 'owner'), membership('solo', 'owner')] as any)
      .mockResolvedValueOnce([{ role: 'member' }] as any)
      .mockResolvedValueOnce([]);
    vi.mocked(prisma.form.findMany).mockResolvedValue([{ id: 'f1' }, { id: 'f2' }] as any);
    vi.mocked(prisma.subscription.findMany).mockResolvedValue([
      { organizationId: 'team', chargebeeSubscriptionId: 'sub_team' },
    ] as any);

    await expect(clearUserDeletionBlockers('u1')).resolves.toEqual({ formCount: 2, organizationCount: 2, failedSubscriptionIds: [] });
    expect(prisma.collaborativeDocument.deleteMany).toHaveBeenCalledWith({
      where: { documentName: { in: ['form:f1', 'form:f2'] } },
    });
    expect(prisma.form.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['f1', 'f2'] } } });
    expect(prisma.organization.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['team', 'solo'] } } });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(cancelSubscriptionImmediately).toHaveBeenCalledWith('sub_team');
  });

  it('keeps organizations that have another owner', async () => {
    vi.mocked(prisma.member.findMany)
      .mockResolvedValueOnce([membership('shared', 'owner')] as any)
      .mockResolvedValueOnce([{ role: 'owner' }] as any);
    vi.mocked(prisma.form.findMany).mockResolvedValue([] as any);

    await expect(clearUserDeletionBlockers('u1')).resolves.toEqual({ formCount: 0, organizationCount: 0, failedSubscriptionIds: [] });
    expect(prisma.organization.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [] } } });
    expect(prisma.subscription.findMany).not.toHaveBeenCalled();
  });

  it('reports a failed Chargebee cancellation instead of throwing', async () => {
    vi.mocked(prisma.member.findMany)
      .mockResolvedValueOnce([membership('solo', 'owner')] as any)
      .mockResolvedValueOnce([]);
    vi.mocked(prisma.form.findMany).mockResolvedValue([] as any);
    vi.mocked(prisma.subscription.findMany).mockResolvedValue([
      { organizationId: 'solo', chargebeeSubscriptionId: 'sub_solo' },
    ] as any);
    vi.mocked(cancelSubscriptionImmediately).mockRejectedValue(new Error('chargebee down'));

    await expect(clearUserDeletionBlockers('u1')).resolves.toEqual({ formCount: 0, organizationCount: 1, failedSubscriptionIds: ['sub_solo'] });
    expect(Sentry.captureException).toHaveBeenCalled();
  });
});
