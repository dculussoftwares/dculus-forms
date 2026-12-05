import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import {
  isProductAnalyticsEnabled,
  sendServerEvent,
  type ProductEventProperties,
} from '../lib/productAnalytics.js';
import { getBoss } from './automation/boss.js';
import { effectiveCreditLimit } from './aiUsageService.js';

/**
 * Daily `org_daily_snapshot` product event: one per organization, built from grouped aggregate
 * queries (never per-organization queries) and sent from a pg-boss cron job at 01:00 UTC.
 *
 * `buildOrgSnapshots` is pure so the aggregation is unit-tested without a database;
 * `loadSnapshotInputs` only gathers grouped rows for it.
 */

export const PRODUCT_ANALYTICS_SNAPSHOT_QUEUE = 'product-analytics-snapshot';
export const PRODUCT_ANALYTICS_SNAPSHOT_CRON = '0 1 * * *';
const SCHEDULE_KEY = 'daily';
/** Events sent in parallel per batch, so a large instance does not open thousands of requests at once. */
const SEND_BATCH_SIZE = 25;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface SnapshotInputs {
  now: Date;
  organizations: Array<{
    id: string;
    createdAt: Date;
    subscription: {
      planId: string;
      status: string;
      emailsUsed: number;
      emailsLimit: number | null;
      submissionsUsed: number;
      submissionsLimit: number | null;
      aiCreditsLimit: number | null;
    } | null;
  }>;
  memberCounts: Array<{ organizationId: string; count: number }>;
  /** Live (not deleted) forms. */
  forms: Array<{ id: string; organizationId: string; isPublished: boolean; updatedAt: Date }>;
  responses1d: Array<{ formId: string; count: number }>;
  responses30d: Array<{ formId: string; count: number }>;
  /** Latest response per form, over all time (not only the last 30 days). */
  lastResponses: Array<{ formId: string; lastSubmittedAt: Date | null }>;
  views30d: Array<{ formId: string; count: number }>;
  automations: Array<{ id: string; organizationId: string; status: string }>;
  automationRuns1d: Array<{ automationId: string; status: string; count: number }>;
  plugins: Array<{ id: string; formId: string; type: string; enabled: boolean }>;
  failedDeliveries1d: Array<{ pluginId: string; count: number }>;
  /** Credits used in the current AI-usage period, per organization. */
  aiUsage: Array<{ organizationId: string; creditsUsedMilli: number }>;
  /**
   * Effective AI-credit allowance per organization, as `aiUsageService` enforces it (plan default
   * when the subscription has no synced limit yet). `null` = unlimited.
   */
  aiCreditLimits: Array<{ organizationId: string; limit: number | null }>;
  pdfGenerators: Array<{ id: string; formId: string }>;
  pdfResults1d: Array<{ generatorId: string; count: number }>;
  lastSessions: Array<{ organizationId: string; lastActiveAt: Date | null }>;
}

export interface OrgSnapshot {
  organizationId: string;
  properties: ProductEventProperties;
}

/** Event-property-safe suffix for a plugin type (`google-sheets` → `google_sheets`). */
export function integrationKey(type: string): string {
  return `integrations_${type.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'other'}`;
}

function add(map: Map<string, number>, key: string | undefined, amount: number): void {
  if (!key) return;
  map.set(key, (map.get(key) ?? 0) + amount);
}

function latest(a: Date | null | undefined, b: Date | null | undefined): Date | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return a > b ? a : b;
}

/** Turns grouped rows into one snapshot per organization. Pure. */
export function buildOrgSnapshots(inputs: SnapshotInputs): OrgSnapshot[] {
  const formOrg = new Map(inputs.forms.map((form) => [form.id, form.organizationId]));
  const automationOrg = new Map(inputs.automations.map((automation) => [automation.id, automation.organizationId]));
  const pluginOrg = new Map<string, string>();
  for (const plugin of inputs.plugins) {
    const organizationId = formOrg.get(plugin.formId);
    if (organizationId) pluginOrg.set(plugin.id, organizationId);
  }
  const generatorOrg = new Map<string, string>();
  for (const generator of inputs.pdfGenerators) {
    const organizationId = formOrg.get(generator.formId);
    if (organizationId) generatorOrg.set(generator.id, organizationId);
  }

  const members = new Map(inputs.memberCounts.map((row) => [row.organizationId, row.count]));
  const totalForms = new Map<string, number>();
  const liveForms = new Map<string, number>();
  const lastActivity = new Map<string, Date | null>();
  const touch = (organizationId: string | undefined, at: Date | null | undefined) => {
    if (organizationId) lastActivity.set(organizationId, latest(lastActivity.get(organizationId), at));
  };

  for (const form of inputs.forms) {
    add(totalForms, form.organizationId, 1);
    if (form.isPublished) add(liveForms, form.organizationId, 1);
    touch(form.organizationId, form.updatedAt);
  }

  const responses1d = new Map<string, number>();
  for (const row of inputs.responses1d) add(responses1d, formOrg.get(row.formId), row.count);
  const responses30d = new Map<string, number>();
  for (const row of inputs.responses30d) add(responses30d, formOrg.get(row.formId), row.count);
  for (const row of inputs.lastResponses) touch(formOrg.get(row.formId), row.lastSubmittedAt);
  const views30d = new Map<string, number>();
  for (const row of inputs.views30d) add(views30d, formOrg.get(row.formId), row.count);

  const activeAutomations = new Map<string, number>();
  for (const automation of inputs.automations) {
    if (automation.status === 'ACTIVE') add(activeAutomations, automation.organizationId, 1);
  }
  const runs1d = new Map<string, number>();
  const failures1d = new Map<string, number>();
  for (const row of inputs.automationRuns1d) {
    const organizationId = automationOrg.get(row.automationId);
    add(runs1d, organizationId, row.count);
    if (row.status === 'FAILED') add(failures1d, organizationId, row.count);
  }

  const activeIntegrations = new Map<string, number>();
  const integrationsByType = new Map<string, Map<string, number>>();
  for (const plugin of inputs.plugins) {
    const organizationId = pluginOrg.get(plugin.id);
    if (!organizationId || !plugin.enabled) continue;
    add(activeIntegrations, organizationId, 1);
    const byType = integrationsByType.get(organizationId) ?? new Map<string, number>();
    add(byType, integrationKey(plugin.type), 1);
    integrationsByType.set(organizationId, byType);
  }
  const deliveriesFailed = new Map<string, number>();
  for (const row of inputs.failedDeliveries1d) add(deliveriesFailed, pluginOrg.get(row.pluginId), row.count);

  const aiCredits = new Map<string, number>();
  for (const row of inputs.aiUsage) add(aiCredits, row.organizationId, row.creditsUsedMilli);
  const aiCreditLimits = new Map(inputs.aiCreditLimits.map((row) => [row.organizationId, row.limit]));
  const pdfGenerated = new Map<string, number>();
  for (const row of inputs.pdfResults1d) add(pdfGenerated, generatorOrg.get(row.generatorId), row.count);
  for (const row of inputs.lastSessions) touch(row.organizationId, row.lastActiveAt);

  return inputs.organizations.map((organization) => {
    const id = organization.id;
    const subscription = organization.subscription;
    const lastActive = latest(lastActivity.get(id), organization.createdAt) ?? organization.createdAt;
    const properties: ProductEventProperties = {
      organization_id: id,
      plan: subscription?.planId,
      subscription_status: subscription?.status,
      members: members.get(id) ?? 0,
      total_forms: totalForms.get(id) ?? 0,
      live_forms: liveForms.get(id) ?? 0,
      responses_1d: responses1d.get(id) ?? 0,
      responses_30d: responses30d.get(id) ?? 0,
      views_30d: views30d.get(id) ?? 0,
      active_automations: activeAutomations.get(id) ?? 0,
      automation_runs_1d: runs1d.get(id) ?? 0,
      automation_failures_1d: failures1d.get(id) ?? 0,
      active_integrations: activeIntegrations.get(id) ?? 0,
      deliveries_failed_1d: deliveriesFailed.get(id) ?? 0,
      emails_used: subscription?.emailsUsed,
      emails_limit: subscription?.emailsLimit,
      submissions_used: subscription?.submissionsUsed,
      submissions_limit: subscription?.submissionsLimit,
      ai_credits_used: (aiCredits.get(id) ?? 0) / 1000,
      ai_credits_limit: aiCreditLimits.get(id),
      pdf_generated_1d: pdfGenerated.get(id) ?? 0,
      days_since_last_activity: Math.max(0, Math.floor((inputs.now.getTime() - lastActive.getTime()) / DAY_MS)),
    };
    for (const [key, count] of integrationsByType.get(id) ?? []) properties[key] = count;
    return { organizationId: id, properties };
  });
}

/** Gathers the grouped rows for `buildOrgSnapshots`: a fixed number of queries, whatever the org count. */
export async function loadSnapshotInputs(now: Date = new Date()): Promise<SnapshotInputs> {
  const dayAgo = new Date(now.getTime() - DAY_MS);
  const monthAgo = new Date(now.getTime() - 30 * DAY_MS);

  const [
    organizations,
    memberGroups,
    forms,
    responses1dGroups,
    responses30dGroups,
    lastResponseGroups,
    views30dGroups,
    automations,
    runGroups,
    plugins,
    failedDeliveryGroups,
    aiUsage,
    pdfGenerators,
    pdfResultGroups,
    sessionGroups,
  ] = await Promise.all([
    prisma.organization.findMany({
      select: {
        id: true,
        createdAt: true,
        subscription: {
          select: {
            planId: true,
            status: true,
            emailsUsed: true,
            emailsLimit: true,
            submissionsUsed: true,
            submissionsLimit: true,
            aiCreditsLimit: true,
          },
        },
      },
    }),
    prisma.member.groupBy({ by: ['organizationId'], _count: { _all: true } }),
    prisma.form.findMany({
      where: { deletedAt: null },
      select: { id: true, organizationId: true, isPublished: true, updatedAt: true },
    }),
    prisma.response.groupBy({
      by: ['formId'],
      where: { deletedAt: null, submittedAt: { gte: dayAgo } },
      _count: { _all: true },
    }),
    prisma.response.groupBy({
      by: ['formId'],
      where: { deletedAt: null, submittedAt: { gte: monthAgo } },
      _count: { _all: true },
    }),
    prisma.response.groupBy({
      by: ['formId'],
      where: { deletedAt: null },
      _max: { submittedAt: true },
    }),
    prisma.formViewAnalytics.groupBy({
      by: ['formId'],
      where: { viewedAt: { gte: monthAgo } },
      _count: { _all: true },
    }),
    prisma.automation.findMany({ select: { id: true, organizationId: true, status: true } }),
    prisma.automationRun.groupBy({
      by: ['automationId', 'status'],
      where: { startedAt: { gte: dayAgo } },
      _count: { _all: true },
    }),
    prisma.formPlugin.findMany({ select: { id: true, formId: true, type: true, enabled: true } }),
    prisma.pluginDelivery.groupBy({
      by: ['pluginId'],
      where: { status: 'failed', deliveredAt: { gte: dayAgo } },
      _count: { _all: true },
    }),
    prisma.aIUsage.findMany({
      where: { periodStart: { lte: now }, periodEnd: { gt: now } },
      select: { organizationId: true, creditsUsedMilli: true },
    }),
    prisma.pdfGenerator.findMany({ select: { id: true, formId: true } }),
    prisma.pdfGenerationResult.groupBy({
      by: ['generatorId'],
      where: { status: 'success', generatedAt: { gte: dayAgo } },
      _count: { _all: true },
    }),
    prisma.session.groupBy({
      by: ['activeOrganizationId'],
      where: { activeOrganizationId: { not: null }, impersonatedBy: null },
      _max: { updatedAt: true },
    }),
  ]);

  return {
    now,
    organizations,
    aiCreditLimits: await loadAiCreditLimits(organizations),
    memberCounts: memberGroups.map((row) => ({ organizationId: row.organizationId, count: row._count._all })),
    forms,
    responses1d: responses1dGroups.map((row) => ({ formId: row.formId, count: row._count._all })),
    responses30d: responses30dGroups.map((row) => ({ formId: row.formId, count: row._count._all })),
    lastResponses: lastResponseGroups.map((row) => ({ formId: row.formId, lastSubmittedAt: row._max.submittedAt })),
    views30d: views30dGroups.map((row) => ({ formId: row.formId, count: row._count._all })),
    automations,
    automationRuns1d: runGroups.map((row) => ({ automationId: row.automationId, status: row.status, count: row._count._all })),
    plugins,
    failedDeliveries1d: failedDeliveryGroups.map((row) => ({ pluginId: row.pluginId, count: row._count._all })),
    aiUsage,
    pdfGenerators,
    pdfResults1d: pdfResultGroups.map((row) => ({ generatorId: row.generatorId, count: row._count._all })),
    lastSessions: sessionGroups
      .filter((row) => row.activeOrganizationId)
      .map((row) => ({ organizationId: row.activeOrganizationId as string, lastActiveAt: row._max.updatedAt })),
  };
}

/**
 * Effective AI-credit allowance per organization, through `aiUsageService`'s own fallback logic.
 * Organizations sharing a plan/status/limit share one lookup, so this is a handful of (cached)
 * catalog reads, not one per organization.
 */
async function loadAiCreditLimits(
  organizations: SnapshotInputs['organizations']
): Promise<SnapshotInputs['aiCreditLimits']> {
  const lookups = new Map<string, Promise<number>>();
  return Promise.all(
    organizations.map(async ({ id, subscription }) => {
      const key = subscription
        ? `${subscription.planId}|${subscription.status}|${subscription.aiCreditsLimit ?? ''}`
        : 'none';
      let lookup = lookups.get(key);
      if (!lookup) {
        lookup = effectiveCreditLimit(subscription);
        lookups.set(key, lookup);
      }
      const limit = await lookup;
      return { organizationId: id, limit: Number.isFinite(limit) ? limit : null };
    })
  );
}

/** Builds and sends today's snapshots. Returns how many were sent (0 when analytics is off). */
export async function runOrgDailySnapshot(now: Date = new Date()): Promise<number> {
  if (!isProductAnalyticsEnabled()) return 0;
  const snapshots = buildOrgSnapshots(await loadSnapshotInputs(now));
  for (let i = 0; i < snapshots.length; i += SEND_BATCH_SIZE) {
    await Promise.all(
      snapshots
        .slice(i, i + SEND_BATCH_SIZE)
        .map((snapshot) => sendServerEvent('org_daily_snapshot', { properties: snapshot.properties }))
    );
  }
  logger.info(`[Product Analytics] Sent ${snapshots.length} org_daily_snapshot events`);
  return snapshots.length;
}

/**
 * Registers the daily snapshot on pg-boss (needs the automation engine's boss to be started).
 * Without analytics configured the schedule is removed, so a disabled environment never runs it.
 */
export async function initializeProductAnalyticsSnapshot(): Promise<void> {
  const boss = getBoss();
  if (!boss) return;

  await boss.createQueue(PRODUCT_ANALYTICS_SNAPSHOT_QUEUE);
  if (!isProductAnalyticsEnabled()) {
    await boss.unschedule(PRODUCT_ANALYTICS_SNAPSHOT_QUEUE, SCHEDULE_KEY);
    return;
  }

  await boss.schedule(PRODUCT_ANALYTICS_SNAPSHOT_QUEUE, PRODUCT_ANALYTICS_SNAPSHOT_CRON, {}, { key: SCHEDULE_KEY, tz: 'UTC' });
  await boss.work(PRODUCT_ANALYTICS_SNAPSHOT_QUEUE, async () => {
    try {
      await runOrgDailySnapshot();
    } catch (error) {
      // Analytics only: log and let the next day's run try again instead of retrying now.
      logger.warn('[Product Analytics] Daily snapshot failed:', error);
    }
  });
  logger.info(`[Product Analytics] Daily snapshot scheduled (${PRODUCT_ANALYTICS_SNAPSHOT_CRON} UTC)`);
}
