import { Prisma } from '#prisma-client';
import { prisma } from './prisma.js';
import {
  trackServerEventDeferred,
  type ProductEventName,
  type ProductEventProperties,
} from './productAnalytics.js';
import { PREVIEW_RESPONSE_SOURCE } from '../services/tagService.js';
import type { EmailAnalyticsContext } from '../services/emailService.js';

/**
 * Database-backed context for product events: the organization's plan and "is this the first"
 * checks. Everything here runs inside `trackServerEventDeferred`, i.e. only when analytics is
 * enabled and never on the caller's await chain.
 */

/** The organization's current subscription plan id, or undefined (no row / lookup failed). */
export async function getOrganizationPlan(organizationId: string): Promise<string | undefined> {
  const subscription = await prisma.subscription.findUnique({
    where: { organizationId },
    select: { planId: true },
  });
  return subscription?.planId ?? undefined;
}

export interface OrgEventOptions {
  profileId?: string | null;
  properties?: ProductEventProperties;
  /** Plan already known to the caller; skips the lookup. `null` means "do not add a plan". */
  plan?: string | null;
  /** Extra properties that need queries of their own (counts etc.). Return null to drop the event. */
  extra?: () => Promise<ProductEventProperties | null>;
}

/**
 * Tracks an event scoped to an organization: adds `organization_id` and the org's `plan`
 * (looked up unless given). Fire-and-forget, never throws.
 */
export function trackOrgEvent(name: ProductEventName, organizationId: string | null | undefined, options: OrgEventOptions = {}): void {
  trackServerEventDeferred(name, async () => {
    const [plan, extra] = await Promise.all([
      options.plan !== undefined || !organizationId ? Promise.resolve(options.plan ?? undefined) : getOrganizationPlan(organizationId),
      options.extra ? options.extra() : Promise.resolve({}),
    ]);
    if (extra === null) return null;
    return {
      profileId: options.profileId,
      properties: { organization_id: organizationId ?? undefined, plan, ...options.properties, ...extra },
    };
  });
}

/**
 * Like `trackOrgEvent` for code that only knows the form: the organization (and its plan) are
 * looked up deferred. Dropped when the form no longer exists.
 */
export function trackFormEvent(name: ProductEventName, formId: string, options: Omit<OrgEventOptions, 'plan'> = {}): void {
  trackServerEventDeferred(name, async () => {
    const form = await prisma.form.findUnique({ where: { id: formId }, select: { organizationId: true } });
    if (!form) return null;
    const [plan, extra] = await Promise.all([
      getOrganizationPlan(form.organizationId),
      options.extra ? options.extra() : Promise.resolve({}),
    ]);
    if (extra === null) return null;
    return {
      profileId: options.profileId,
      properties: { organization_id: form.organizationId, plan, form_id: formId, ...options.properties, ...extra },
    };
  });
}

/** `email_sent`: kind and outcome only, never the recipient or content. Registered as emailService's observer. */
export function trackEmailSentEvent(analytics: EmailAnalyticsContext | undefined, status: 'sent' | 'failed'): void {
  trackOrgEvent('email_sent', analytics?.organizationId, {
    properties: { kind: analytics?.kind ?? 'other', status },
  });
}

/** True when the organization has exactly one live (not deleted) form. */
export async function isOnlyLiveForm(organizationId: string): Promise<boolean> {
  const count = await prisma.form.count({ where: { organizationId, deletedAt: null }, take: 2 });
  return count === 1;
}

/**
 * True when the organization has no other published live form than `formId`, i.e. publishing
 * `formId` was its first publish (as far as current data shows).
 */
export async function isOnlyPublishedForm(organizationId: string, formId: string): Promise<boolean> {
  const others = await prisma.form.count({
    where: { organizationId, deletedAt: null, isPublished: true, id: { not: formId } },
    take: 1,
  });
  return others === 0;
}

/**
 * True when `responseId` is the form's only live, non-preview response. One indexed lookup for
 * any *other* such response (LIMIT 1), so it stays cheap on large forms.
 */
export async function isFirstLiveResponse(formId: string, responseId: string): Promise<boolean> {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT r.id
    FROM "response" r
    WHERE r."formId" = ${formId}
      AND r.id <> ${responseId}
      AND r."deletedAt" IS NULL
      AND COALESCE(r.metadata->>'source', '') <> ${PREVIEW_RESPONSE_SOURCE}
    LIMIT 1
  `);
  return rows.length === 0;
}
