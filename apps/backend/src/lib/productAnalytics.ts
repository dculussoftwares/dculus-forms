import { OpenPanel } from '@openpanel/sdk';
import { logger } from './logger.js';

/**
 * Server-side product analytics through self-hosted OpenPanel.
 *
 * - No-op unless OPENPANEL_CLIENT_ID and OPENPANEL_CLIENT_SECRET are set.
 * - Fire-and-forget: `trackServerEvent` returns void, never throws, and never
 *   blocks the request path. Failures are logged at debug level only.
 * - Privacy: profileId is the internal user id; properties are limited to
 *   primitive values and keys that look like personal data (emails, names,
 *   answers) are dropped defensively. Emails and names live only on the
 *   OpenPanel profile, which the browser sets via identify (never the server).
 *
 * This runs alongside the existing form view/submission analytics
 * (analyticsService), which it does not replace.
 */

export const DEFAULT_OPENPANEL_API_URL = 'https://analytics.dculus.com/api';

/**
 * Every server-side product event. One event comes from exactly one place; the full plan
 * (source file and properties of each) is in docs/analytics/TRACKING_PLAN.md.
 */
export type ProductEventName =
  // Acquisition / activation
  | 'user_signed_up'
  | 'email_verified'
  | 'organization_created'
  | 'member_invited'
  | 'invitation_accepted'
  // Forms
  | 'form_created'
  | 'form_published'
  | 'form_unpublished'
  | 'form_deleted'
  | 'form_shared'
  | 'template_used'
  | 'quiz_enabled'
  // Responses
  | 'response_submitted'
  | 'first_response_received'
  | 'response_edited'
  | 'response_draft_saved'
  | 'responses_exported'
  | 'response_tagged'
  // Features
  | 'automation_created'
  | 'automation_activated'
  | 'automation_paused'
  | 'automation_run_finished'
  | 'integration_added'
  | 'integration_removed'
  | 'integration_backfill_run'
  | 'automation_backfill_run'
  | 'connection_added'
  | 'connection_shared'
  | 'connection_removed'
  | 'pdf_template_created'
  | 'pdf_generated'
  | 'ai_credits_used'
  | 'ai_form_generated'
  // Emails
  | 'email_sent'
  // Upgrade intent
  | 'limit_reached'
  // Revenue (Chargebee webhooks)
  | 'subscription_started'
  | 'subscription_upgraded'
  | 'subscription_downgraded'
  | 'subscription_cancelled'
  | 'subscription_reactivated'
  | 'payment_succeeded'
  | 'payment_failed'
  | 'refund_issued'
  // Daily per-organization snapshot
  | 'org_daily_snapshot';

export type ProductEventProperties = Record<string, string | number | boolean | null | undefined>;

export interface TrackServerEventOptions {
  /** Internal user id (never an email). */
  profileId?: string | null;
  properties?: ProductEventProperties;
}

const PII_KEY_PATTERN = /e-?mail|(^|_)name$|first_?name|last_?name|full_?name|phone|answers?|response_?data|^data$/i;

let client: OpenPanel | null | undefined;

/** `dev` for *-dev.* hosts, `local` for localhost, otherwise `prod`. */
export function serverEnvironment(baseUrl = process.env.BETTER_AUTH_URL): 'dev' | 'local' | 'prod' {
  let host = '';
  try {
    host = baseUrl ? new URL(baseUrl).hostname.toLowerCase() : '';
  } catch {
    host = '';
  }
  if (!host || host === 'localhost' || host === '127.0.0.1') return 'local';
  return host.includes('-dev.') ? 'dev' : 'prod';
}

function getClient(): OpenPanel | null {
  if (client !== undefined) return client;

  const clientId = process.env.OPENPANEL_CLIENT_ID;
  const clientSecret = process.env.OPENPANEL_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    client = null;
    return client;
  }

  client = new OpenPanel({
    clientId,
    clientSecret,
    apiUrl: process.env.OPENPANEL_API_URL || DEFAULT_OPENPANEL_API_URL,
  });
  client.setGlobalProperties({ app: 'backend', environment: serverEnvironment() });
  return client;
}

/** Keeps primitive values with non-personal keys. */
export function sanitizeProperties(properties: ProductEventProperties = {}): ProductEventProperties {
  const clean: ProductEventProperties = {};
  for (const [key, value] of Object.entries(properties)) {
    if (PII_KEY_PATTERN.test(key)) continue;
    if (value === undefined) continue;
    if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
      clean[key] = value;
    }
  }
  return clean;
}

export function isProductAnalyticsEnabled(): boolean {
  return getClient() !== null;
}

/**
 * Sends one event and resolves when the SDK is done with it. Never rejects. Request paths use
 * `trackServerEvent` instead; this is for background jobs that pace their own sends.
 */
export async function sendServerEvent(name: ProductEventName, options: TrackServerEventOptions = {}): Promise<void> {
  try {
    const openpanel = getClient();
    if (!openpanel) return;

    const properties: Record<string, unknown> = sanitizeProperties(options.properties);
    // Per-event profileId: the client is shared across requests, so never call identify() on it.
    if (options.profileId) properties.profileId = options.profileId;

    await openpanel.track(name, properties);
  } catch (error) {
    logger.debug(`[ProductAnalytics] Failed to send ${name}:`, error);
  }
}

/** Fire-and-forget product event. Never throws, never awaited by callers. */
export function trackServerEvent(name: ProductEventName, options: TrackServerEventOptions = {}): void {
  void sendServerEvent(name, options);
}

/**
 * Fire-and-forget event whose properties need async work (a count, the org's plan). `build` only
 * runs when analytics is enabled, so a disabled environment does no extra queries, and it runs
 * off the caller's await chain, so it never adds latency. Returning null skips the event.
 */
export function trackServerEventDeferred(
  name: ProductEventName,
  build: () => Promise<TrackServerEventOptions | null | undefined>
): void {
  if (!isProductAnalyticsEnabled()) return;
  try {
    void build()
      .then((options) => {
        if (options) trackServerEvent(name, options);
      })
      .catch((error: unknown) => {
        logger.debug(`[ProductAnalytics] Failed to build ${name}:`, error);
      });
  } catch (error) {
    logger.debug(`[ProductAnalytics] Failed to build ${name}:`, error);
  }
}

/** Test helper: forget the cached client so env changes take effect. */
export function resetProductAnalyticsForTests(): void {
  client = undefined;
}
