import { describe, it, expect, vi, beforeEach } from 'vitest';

const { prismaMock, analytics, boss } = vi.hoisted(() => {
  const groupBy = () => vi.fn().mockResolvedValue([]);
  const findMany = () => vi.fn().mockResolvedValue([]);
  return {
    prismaMock: {
      organization: { findMany: findMany() },
      member: { groupBy: groupBy() },
      form: { findMany: findMany() },
      response: { groupBy: groupBy() },
      formViewAnalytics: { groupBy: groupBy() },
      automation: { findMany: findMany() },
      automationRun: { groupBy: groupBy() },
      formPlugin: { findMany: findMany() },
      pluginDelivery: { groupBy: groupBy() },
      aIUsage: { findMany: findMany() },
      pdfGenerator: { findMany: findMany() },
      pdfGenerationResult: { groupBy: groupBy() },
      session: { groupBy: groupBy() },
    },
    analytics: { enabled: vi.fn(), send: vi.fn() },
    boss: { createQueue: vi.fn(), schedule: vi.fn(), unschedule: vi.fn(), work: vi.fn() },
  };
});

vi.mock('../../lib/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../../lib/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } }));
vi.mock('../../lib/productAnalytics.js', () => ({
  isProductAnalyticsEnabled: analytics.enabled,
  sendServerEvent: analytics.send,
}));
vi.mock('../automation/boss.js', () => ({ getBoss: () => boss }));
vi.mock('../aiUsageService.js', () => ({ effectiveCreditLimit: vi.fn() }));

import {
  buildOrgSnapshots,
  initializeProductAnalyticsSnapshot,
  integrationKey,
  loadSnapshotInputs,
  PRODUCT_ANALYTICS_SNAPSHOT_QUEUE,
  runOrgDailySnapshot,
  type SnapshotInputs,
} from '../productAnalyticsSnapshot.js';
import { effectiveCreditLimit } from '../aiUsageService.js';

const NOW = new Date('2026-06-10T01:00:00Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000);

function inputs(overrides: Partial<SnapshotInputs> = {}): SnapshotInputs {
  return {
    now: NOW,
    organizations: [
      {
        id: 'o1',
        createdAt: daysAgo(100),
        subscription: {
          planId: 'starter',
          status: 'active',
          emailsUsed: 12,
          emailsLimit: 500,
          submissionsUsed: 40,
          submissionsLimit: 1000,
          aiCreditsLimit: 200,
        },
      },
      { id: 'o2', createdAt: daysAgo(3), subscription: null },
    ],
    memberCounts: [{ organizationId: 'o1', count: 3 }],
    forms: [
      { id: 'f1', organizationId: 'o1', isPublished: true, updatedAt: daysAgo(20) },
      { id: 'f2', organizationId: 'o1', isPublished: false, updatedAt: daysAgo(40) },
      { id: 'f3', organizationId: 'o2', isPublished: false, updatedAt: daysAgo(3) },
    ],
    responses1d: [{ formId: 'f1', count: 2 }],
    responses30d: [
      { formId: 'f1', count: 9 },
      { formId: 'f2', count: 1 },
      { formId: 'gone', count: 5 },
    ],
    lastResponses: [
      { formId: 'f1', lastSubmittedAt: daysAgo(0.5) },
      { formId: 'f2', lastSubmittedAt: daysAgo(10) },
      { formId: 'gone', lastSubmittedAt: daysAgo(0) },
    ],
    views30d: [{ formId: 'f1', count: 30 }, { formId: 'f3', count: 4 }],
    automations: [
      { id: 'a1', organizationId: 'o1', status: 'ACTIVE' },
      { id: 'a2', organizationId: 'o1', status: 'PAUSED' },
    ],
    automationRuns1d: [
      { automationId: 'a1', status: 'COMPLETED', count: 5 },
      { automationId: 'a1', status: 'FAILED', count: 2 },
      { automationId: 'a2', status: 'FAILED', count: 1 },
    ],
    plugins: [
      { id: 'p1', formId: 'f1', type: 'webhook', enabled: true },
      { id: 'p2', formId: 'f2', type: 'google-sheets', enabled: true },
      { id: 'p3', formId: 'f1', type: 'webhook', enabled: false },
    ],
    failedDeliveries1d: [{ pluginId: 'p1', count: 3 }],
    aiUsage: [{ organizationId: 'o1', creditsUsedMilli: 12500 }],
    aiCreditLimits: [
      { organizationId: 'o1', limit: 200 },
      { organizationId: 'o2', limit: 50 },
    ],
    pdfGenerators: [{ id: 'g1', formId: 'f1' }],
    pdfResults1d: [{ generatorId: 'g1', count: 7 }],
    lastSessions: [{ organizationId: 'o2', lastActiveAt: daysAgo(1) }],
    ...overrides,
  };
}

describe('buildOrgSnapshots', () => {
  it('aggregates grouped rows per organization', () => {
    const [o1, o2] = buildOrgSnapshots(inputs());

    expect(o1.organizationId).toBe('o1');
    expect(o1.properties).toEqual({
      organization_id: 'o1',
      plan: 'starter',
      subscription_status: 'active',
      members: 3,
      total_forms: 2,
      live_forms: 1,
      responses_1d: 2,
      responses_30d: 10,
      views_30d: 30,
      active_automations: 1,
      automation_runs_1d: 8,
      automation_failures_1d: 3,
      active_integrations: 2,
      integrations_webhook: 1,
      integrations_google_sheets: 1,
      deliveries_failed_1d: 3,
      emails_used: 12,
      emails_limit: 500,
      submissions_used: 40,
      submissions_limit: 1000,
      ai_credits_used: 12.5,
      ai_credits_limit: 200,
      pdf_generated_1d: 7,
      days_since_last_activity: 0,
    });

    expect(o2.properties).toMatchObject({
      organization_id: 'o2',
      plan: undefined,
      members: 0,
      total_forms: 1,
      live_forms: 0,
      views_30d: 4,
      active_integrations: 0,
      ai_credits_used: 0,
      ai_credits_limit: 50,
      days_since_last_activity: 1,
    });
  });

  it('measures activity from the latest response even when it is older than 30 days', () => {
    const [snapshot] = buildOrgSnapshots(
      inputs({
        organizations: [{ id: 'o3', createdAt: daysAgo(100), subscription: null }],
        forms: [{ id: 'f9', organizationId: 'o3', isPublished: true, updatedAt: daysAgo(90) }],
        responses30d: [],
        lastResponses: [{ formId: 'f9', lastSubmittedAt: daysAgo(40) }],
        lastSessions: [],
      })
    );
    expect(snapshot.properties.days_since_last_activity).toBe(40);
  });

  it('falls back to the organization creation date for activity', () => {
    const [snapshot] = buildOrgSnapshots(
      inputs({
        organizations: [{ id: 'o3', createdAt: daysAgo(12), subscription: null }],
        forms: [],
        lastSessions: [],
      })
    );
    expect(snapshot.properties.days_since_last_activity).toBe(12);
  });

  it('sanitizes integration keys', () => {
    expect(integrationKey('google-sheets')).toBe('integrations_google_sheets');
    expect(integrationKey('Microsoft Sheets')).toBe('integrations_microsoft_sheets');
    expect(integrationKey('--')).toBe('integrations_other');
  });
});

describe('loadSnapshotInputs', () => {
  beforeEach(() => vi.clearAllMocks());

  it('maps grouped Prisma rows into snapshot inputs', async () => {
    prismaMock.member.groupBy.mockResolvedValueOnce([{ organizationId: 'o1', _count: { _all: 2 } }]);
    prismaMock.organization.findMany.mockResolvedValueOnce([
      { id: 'o1', createdAt: NOW, subscription: { planId: 'starter', status: 'active', aiCreditsLimit: null } },
      { id: 'o2', createdAt: NOW, subscription: { planId: 'starter', status: 'active', aiCreditsLimit: null } },
      { id: 'o3', createdAt: NOW, subscription: { planId: 'enterprise', status: 'active', aiCreditsLimit: null } },
    ]);
    vi.mocked(effectiveCreditLimit).mockImplementation(async (subscription) =>
      subscription?.planId === 'enterprise' ? Infinity : 2000
    );
    prismaMock.response.groupBy
      .mockResolvedValueOnce([{ formId: 'f1', _count: { _all: 1 } }])
      .mockResolvedValueOnce([{ formId: 'f1', _count: { _all: 4 } }])
      .mockResolvedValueOnce([{ formId: 'f1', _max: { submittedAt: daysAgo(45) } }]);
    prismaMock.session.groupBy.mockResolvedValueOnce([
      { activeOrganizationId: 'o1', _max: { updatedAt: NOW } },
      { activeOrganizationId: null, _max: { updatedAt: NOW } },
    ]);

    const loaded = await loadSnapshotInputs(NOW);

    expect(loaded.memberCounts).toEqual([{ organizationId: 'o1', count: 2 }]);
    expect(loaded.responses1d).toEqual([{ formId: 'f1', count: 1 }]);
    expect(loaded.responses30d).toEqual([{ formId: 'f1', count: 4 }]);
    expect(loaded.lastResponses).toEqual([{ formId: 'f1', lastSubmittedAt: daysAgo(45) }]);
    expect(loaded.lastSessions).toEqual([{ organizationId: 'o1', lastActiveAt: NOW }]);
    expect(prismaMock.response.groupBy).toHaveBeenCalledTimes(3);
    expect(prismaMock.response.groupBy).toHaveBeenNthCalledWith(3, {
      by: ['formId'],
      where: { deletedAt: null },
      _max: { submittedAt: true },
    });
    // Plan default when no limit is synced; unlimited (Infinity) becomes null; one lookup per plan.
    expect(loaded.aiCreditLimits).toEqual([
      { organizationId: 'o1', limit: 2000 },
      { organizationId: 'o2', limit: 2000 },
      { organizationId: 'o3', limit: null },
    ]);
    expect(effectiveCreditLimit).toHaveBeenCalledTimes(2);
  });
});

describe('runOrgDailySnapshot', () => {
  beforeEach(() => vi.clearAllMocks());

  it('does nothing when analytics is disabled', async () => {
    analytics.enabled.mockReturnValue(false);
    await expect(runOrgDailySnapshot(NOW)).resolves.toBe(0);
    expect(prismaMock.organization.findMany).not.toHaveBeenCalled();
  });

  it('sends one event per organization', async () => {
    analytics.enabled.mockReturnValue(true);
    prismaMock.organization.findMany.mockResolvedValueOnce([
      { id: 'o1', createdAt: daysAgo(1), subscription: null },
      { id: 'o2', createdAt: daysAgo(1), subscription: null },
    ]);
    await expect(runOrgDailySnapshot(NOW)).resolves.toBe(2);
    expect(analytics.send).toHaveBeenCalledTimes(2);
    expect(analytics.send).toHaveBeenCalledWith('org_daily_snapshot', {
      properties: expect.objectContaining({ organization_id: 'o1' }),
    });
  });
});

describe('initializeProductAnalyticsSnapshot', () => {
  beforeEach(() => vi.clearAllMocks());

  it('schedules the daily job at 01:00 UTC when analytics is enabled', async () => {
    analytics.enabled.mockReturnValue(true);
    await initializeProductAnalyticsSnapshot();
    expect(boss.createQueue).toHaveBeenCalledWith(PRODUCT_ANALYTICS_SNAPSHOT_QUEUE);
    expect(boss.schedule).toHaveBeenCalledWith(PRODUCT_ANALYTICS_SNAPSHOT_QUEUE, '0 1 * * *', {}, { key: 'daily', tz: 'UTC' });
    expect(boss.work).toHaveBeenCalledWith(PRODUCT_ANALYTICS_SNAPSHOT_QUEUE, expect.any(Function));
  });

  it('removes the schedule when analytics is disabled', async () => {
    analytics.enabled.mockReturnValue(false);
    await initializeProductAnalyticsSnapshot();
    expect(boss.unschedule).toHaveBeenCalledWith(PRODUCT_ANALYTICS_SNAPSHOT_QUEUE, 'daily');
    expect(boss.schedule).not.toHaveBeenCalled();
    expect(boss.work).not.toHaveBeenCalled();
  });
});
