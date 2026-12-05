import { describe, it, expect, vi, beforeEach } from 'vitest';

const { deferred, prismaMock } = vi.hoisted(() => ({
  deferred: vi.fn(),
  prismaMock: {
    subscription: { findUnique: vi.fn() },
    form: { count: vi.fn(), findUnique: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));

vi.mock('../productAnalytics.js', () => ({ trackServerEventDeferred: deferred }));
vi.mock('../prisma.js', () => ({ prisma: prismaMock }));

import {
  getOrganizationPlan,
  isFirstLiveResponse,
  isOnlyLiveForm,
  isOnlyPublishedForm,
  trackEmailSentEvent,
  trackFormEvent,
  trackOrgEvent,
} from '../productAnalyticsContext.js';

/** Runs the builder passed to trackServerEventDeferred by the most recent call. */
async function build() {
  const builder = deferred.mock.calls.at(-1)![1] as () => Promise<unknown>;
  return builder();
}

describe('productAnalyticsContext', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.subscription.findUnique.mockResolvedValue({ planId: 'starter' });
  });

  it('looks up the plan', async () => {
    await expect(getOrganizationPlan('o1')).resolves.toBe('starter');
    prismaMock.subscription.findUnique.mockResolvedValueOnce(null);
    await expect(getOrganizationPlan('o1')).resolves.toBeUndefined();
  });

  it('adds organization_id and plan to org events', async () => {
    trackOrgEvent('form_created', 'o1', { profileId: 'u1', properties: { form_id: 'f1' } });
    expect(deferred).toHaveBeenCalledWith('form_created', expect.any(Function));
    await expect(build()).resolves.toEqual({
      profileId: 'u1',
      properties: { organization_id: 'o1', plan: 'starter', form_id: 'f1' },
    });
  });

  it('skips the plan lookup when the caller knows it, and merges extra properties', async () => {
    trackOrgEvent('limit_reached', 'o1', { plan: 'advanced', extra: async () => ({ is_first: true }) });
    await expect(build()).resolves.toEqual({
      profileId: undefined,
      properties: { organization_id: 'o1', plan: 'advanced', is_first: true },
    });
    expect(prismaMock.subscription.findUnique).not.toHaveBeenCalled();
  });

  it('drops the event when extra returns null', async () => {
    trackOrgEvent('first_response_received', 'o1', { plan: null, extra: async () => null });
    await expect(build()).resolves.toBeNull();
  });

  it('resolves the organization from a form', async () => {
    prismaMock.form.findUnique.mockResolvedValueOnce({ organizationId: 'o2' });
    trackFormEvent('pdf_generated', 'f1', { properties: { trigger: 'generator' } });
    await expect(build()).resolves.toEqual({
      profileId: undefined,
      properties: { organization_id: 'o2', plan: 'starter', form_id: 'f1', trigger: 'generator' },
    });

    prismaMock.form.findUnique.mockResolvedValueOnce(null);
    trackFormEvent('pdf_generated', 'gone');
    await expect(build()).resolves.toBeNull();
  });

  it('turns an email delivery into email_sent without the recipient', async () => {
    trackEmailSentEvent({ kind: 'automation', organizationId: 'o1' }, 'failed');
    expect(deferred).toHaveBeenLastCalledWith('email_sent', expect.any(Function));
    await expect(build()).resolves.toEqual({
      profileId: undefined,
      properties: { organization_id: 'o1', plan: 'starter', kind: 'automation', status: 'failed' },
    });

    trackEmailSentEvent(undefined, 'sent');
    await expect(build()).resolves.toEqual({
      profileId: undefined,
      properties: { organization_id: undefined, plan: undefined, kind: 'other', status: 'sent' },
    });
  });

  it('answers the "first" checks with bounded queries', async () => {
    prismaMock.form.count.mockResolvedValueOnce(1);
    await expect(isOnlyLiveForm('o1')).resolves.toBe(true);
    expect(prismaMock.form.count).toHaveBeenLastCalledWith({ where: { organizationId: 'o1', deletedAt: null }, take: 2 });

    prismaMock.form.count.mockResolvedValueOnce(0);
    await expect(isOnlyPublishedForm('o1', 'f1')).resolves.toBe(true);
    prismaMock.form.count.mockResolvedValueOnce(1);
    await expect(isOnlyPublishedForm('o1', 'f1')).resolves.toBe(false);

    prismaMock.$queryRaw.mockResolvedValueOnce([]);
    await expect(isFirstLiveResponse('f1', 'r1')).resolves.toBe(true);
    prismaMock.$queryRaw.mockResolvedValueOnce([{ id: 'r0' }]);
    await expect(isFirstLiveResponse('f1', 'r1')).resolves.toBe(false);
  });
});
