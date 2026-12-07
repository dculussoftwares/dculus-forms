import { randomBytes } from 'crypto';
import { FieldType, resolveLabelForDisplay } from '@dculus/types';
import { formRepository } from '../repositories/index.js';
import { getFormSchemaFromHocuspocus } from './hocuspocus.js';
import { getFieldAnalytics } from './fieldAnalytics/index.js';
import { getFormResponses } from './fieldAnalytics/base.js';
import { analyticsConfigArgs, extractFieldAnalyticsConfig } from './fieldAnalytics/fieldConfig.js';
import { REMOVED_OPTIONS_LABEL } from './fieldAnalytics/types.js';
import { logger } from '../lib/logger.js';
import { liveInsightsPubSub } from './liveInsightsPubSub.js';
import { INSIGHTS_ORIGIN_ID } from './liveInsightsPubSub.js';
import { isClusterMode } from '../lib/cluster.js';
import { getRealtimeBus } from '../lib/realtimeBus.js';
export { liveInsightsPubSub, notifyFormInsightsChanged, type FieldAnalyticsUpdate } from './liveInsightsPubSub.js';

// ---------------------------------------------------------------------------
// Public live results (token link, no auth, choice, yes/no, rating and matrix aggregates only)
// ---------------------------------------------------------------------------

export interface PublicLiveOption {
  label: string;
  count: number;
  percent: number;
}
export interface PublicLiveRow {
  label: string;
  options: PublicLiveOption[];
}
export interface PublicLiveQuestion {
  fieldId: string;
  label: string;
  type: string;
  /** Flat questions: the answer options. Empty for matrix questions (see `rows`). */
  options: PublicLiveOption[];
  /** Matrix questions only: one entry per row, each with the counts per column. */
  rows?: PublicLiveRow[];
}
export interface PublicLiveResults {
  formTitle: string;
  totalResponses: number;
  questions: PublicLiveQuestion[];
}

/**
 * Field types that may appear on the public page: closed answer sets only. Free text, emails,
 * files, signatures, addresses, dates and the like are never exposed, whatever the field config.
 */
export const PUBLIC_LIVE_FIELD_TYPES: ReadonlySet<string> = new Set([
  FieldType.RADIO_FIELD,
  FieldType.SELECT_FIELD,
  FieldType.CHECKBOX_FIELD,
  FieldType.YES_NO_FIELD,
  FieldType.RATING_FIELD,
  FieldType.MATRIX_FIELD,
]);

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Pulls label/count/percent rows out of a choice analytics result; null when the shape is not a closed choice set. */
export const toPublicOptions = (analytics: any): PublicLiveOption[] | null => {
  let rows: Array<{ label: string; count: number; percent: number }> | null = null;
  if (Array.isArray(analytics?.individualOptions)) {
    rows = analytics.individualOptions.map((o: any) => ({ label: o.option, count: o.count, percent: o.percentage }));
  } else if (Array.isArray(analytics?.options)) {
    rows = analytics.options.map((o: any) => ({ label: o.option, count: o.count, percent: o.percentage }));
  } else if (Array.isArray(analytics?.distribution) && analytics.distribution.every((d: any) => typeof d?.value === 'number')) {
    rows = analytics.distribution.map((d: any) => ({ label: String(d.value), count: d.count, percent: d.percentage }));
  }
  if (!rows) return null;
  return rows
    .filter((r) => r.label !== REMOVED_OPTIONS_LABEL)
    .map((r) => ({ label: String(r.label), count: Number(r.count) || 0, percent: round1(Number(r.percent) || 0) }));
};

/** Matrix analytics -> per-row counts per column (aggregates only); null when it has no rows or columns. */
export const toPublicMatrixRows = (analytics: any): PublicLiveRow[] | null => {
  if (!Array.isArray(analytics?.rows) || analytics.rows.length === 0) return null;
  const rows: PublicLiveRow[] = analytics.rows.map((row: any) => ({
    label: String(row?.label ?? ''),
    options: (Array.isArray(row?.distribution) ? row.distribution : []).map((d: any) => ({
      label: String(d?.label ?? ''),
      count: Number(d?.count) || 0,
      percent: round1(Number(d?.percentage) || 0),
    })),
  }));
  return rows.every((row) => row.options.length > 0) ? rows : null;
};

/** True when the schema field has what the public page needs (a configured choice list / matrix grid). */
const isShareableField = (field: any): boolean => {
  if (!field || field.deleted || typeof field.id !== 'string') return false;
  if (!PUBLIC_LIVE_FIELD_TYPES.has(field.type)) return false;
  // Without a configured option list a choice field would bucket raw respondent text.
  if (
    field.type === FieldType.RADIO_FIELD ||
    field.type === FieldType.SELECT_FIELD ||
    field.type === FieldType.CHECKBOX_FIELD
  ) {
    return !!extractFieldAnalyticsConfig(field).extras?.options?.length;
  }
  if (field.type === FieldType.MATRIX_FIELD) {
    return Array.isArray(field.rows) && field.rows.length > 0 && Array.isArray(field.columns) && field.columns.length > 0;
  }
  return true;
};

/** Labels of the questions a public live link would show, from the schema alone (no responses read). */
export const listShareableQuestionLabels = (schema: any): string[] => {
  const labels: string[] = [];
  for (const page of Array.isArray(schema?.pages) ? schema.pages : []) {
    for (const field of Array.isArray(page?.fields) ? page.fields : []) {
      if (!isShareableField(field)) continue;
      labels.push(resolveLabelForDisplay(field.label, schema) || `Field ${field.id}`);
    }
  }
  return labels;
};

export const generateLiveResultsToken = (): string => randomBytes(32).toString('base64url');

/** Enable (new unguessable token; kept if already enabled) or disable (token revoked) the public link. */
export const setLiveResults = async (formId: string, enabled: boolean): Promise<string | null> => {
  if (!enabled) {
    await formRepository.update({
      where: { id: formId },
      data: { liveResultsEnabled: false, liveResultsToken: null },
    });
    invalidatePublicLiveCache();
    closeLiveLink(formId);
    return null;
  }
  const existing = await formRepository.findUnique({
    where: { id: formId },
    select: { liveResultsEnabled: true, liveResultsToken: true },
  });
  if (existing?.liveResultsEnabled && existing.liveResultsToken) return existing.liveResultsToken;
  const token = generateLiveResultsToken();
  await formRepository.update({
    where: { id: formId },
    data: { liveResultsEnabled: true, liveResultsToken: token },
  });
  return token;
};

/** Rotate the public token in one update (old link dies at once). Null when the link is not enabled. */
export const regenerateLiveResults = async (formId: string): Promise<string | null> => {
  const existing = await formRepository.findUnique({
    where: { id: formId },
    select: { liveResultsEnabled: true },
  });
  if (!existing?.liveResultsEnabled) return null;
  const token = generateLiveResultsToken();
  await formRepository.update({ where: { id: formId }, data: { liveResultsToken: token } });
  invalidatePublicLiveCache();
  closeLiveLink(formId);
  return token;
};

// Disabled / rotated links end the public subscriptions that were opened on the old token.
const closeListeners = new Map<string, Set<() => void>>();
const closeLiveLinkLocal = (formId: string): void => {
  for (const fn of [...(closeListeners.get(formId) ?? [])]) fn();
};

// Cluster mode: other replicas hold their own subscriptions and public-results cache.
const LIVE_LINK_CHANNEL = 'dculus:live-link:closed';
const LIVE_LINK_ORIGIN = INSIGHTS_ORIGIN_ID;
let liveLinkBridge = false;
const ensureLiveLinkBridge = (): void => {
  if (liveLinkBridge || !isClusterMode()) return;
  liveLinkBridge = true;
  getRealtimeBus()
    .subscribe(LIVE_LINK_CHANNEL, (raw) => {
      try {
        const { o, f } = JSON.parse(raw) as { o?: string; f?: string };
        if (!f || o === LIVE_LINK_ORIGIN) return;
        invalidatePublicLiveCache();
        closeLiveLinkLocal(f);
      } catch {
        // ignore malformed message
      }
    })
    .catch(() => {
      liveLinkBridge = false;
    });
};

const closeLiveLink = (formId: string): void => {
  closeLiveLinkLocal(formId);
  if (isClusterMode()) {
    void getRealtimeBus().publish(LIVE_LINK_CHANNEL, JSON.stringify({ o: LIVE_LINK_ORIGIN, f: formId }));
  }
};

/**
 * Public subscription stream for a form: `{ totalResponses }` per live event (never the form id or
 * response id), completing as soon as the link is disabled or its token rotated.
 */
export const PUBLIC_LIVE_REVALIDATE_MS = 30_000;

export const subscribePublicLiveUpdates = (formId: string, token?: string): AsyncGenerator<{ totalResponses: number }, void, undefined> => {
  ensureLiveLinkBridge();
  const inner = liveInsightsPubSub.subscribe(formId);
  const done: IteratorResult<{ totalResponses: number }, void> = { value: undefined, done: true };
  let ended = false;
  let resolveClosed!: () => void;
  const closed = new Promise<void>((resolve) => (resolveClosed = resolve));
  const onClose = () => {
    resolveClosed();
  };
  let set = closeListeners.get(formId);
  if (!set) closeListeners.set(formId, (set = new Set()));
  set.add(onClose);

  // Safety net for a missed revocation broadcast (Redis blip, another replica): re-check the token
  // against the database now and then, so a disabled or rotated link cannot keep streaming.
  let failedChecks = 0;
  const revalidate = token
    ? setInterval(() => {
        findFormByLiveResultsToken(token)
          .then((form) => {
            failedChecks = 0;
            if (!form || form.id !== formId) onClose();
          })
          .catch(() => {
            // A lookup that keeps failing must not keep a possibly revoked link streaming.
            if (++failedChecks >= 3) onClose();
          });
      }, PUBLIC_LIVE_REVALIDATE_MS)
    : undefined;
  revalidate?.unref?.();

  const end = async () => {
    if (ended) return;
    ended = true;
    if (revalidate) clearInterval(revalidate);
    const current = closeListeners.get(formId);
    current?.delete(onClose);
    if (current && current.size === 0) closeListeners.delete(formId);
    await inner.return(undefined);
  };

  const iterator = {
    next: async (): Promise<IteratorResult<{ totalResponses: number }, void>> => {
      if (ended) return done;
      const result = await Promise.race([inner.next(), closed.then(() => null)]);
      if (result === null || result.done) {
        await end();
        return done;
      }
      return { value: { totalResponses: result.value.totalResponses }, done: false };
    },
    return: async () => {
      await end();
      return done;
    },
    throw: async (error: unknown) => {
      await end();
      throw error;
    },
    [Symbol.asyncIterator]() {
      return iterator;
    },
    [Symbol.asyncDispose]: async () => {
      await end();
    },
  } as AsyncGenerator<{ totalResponses: number }, void, undefined>;
  return iterator;
};

/** Form behind an active public token, or null (unknown token, disabled, deleted). */
export const findFormByLiveResultsToken = async (token: string) => {
  if (typeof token !== 'string' || token.length < 16 || token.length > 128) return null;
  const form = await formRepository.findUnique({
    where: { liveResultsToken: token },
    select: { id: true, title: true, formSchema: true, liveResultsEnabled: true, deletedAt: true },
  });
  if (!form || !form.liveResultsEnabled || form.deletedAt) return null;
  return form;
};

// Short per-token cache (and in-flight dedupe) for the public query: a whole audience polling and
// refetching on every subscription event would otherwise recompute the analytics per request.
// Only valid tokens are cached, so unknown tokens always hit the strict rate limit.
export const PUBLIC_LIVE_CACHE_TTL_MS = 2000;
const PUBLIC_LIVE_CACHE_MAX = 500;
const publicLiveCache = new Map<string, { at: number; promise: Promise<PublicLiveResults | null> }>();

export const invalidatePublicLiveCache = (): void => publicLiveCache.clear();

/** True when a fresh result for this token is cached (serving it costs no analytics work). */
export const hasFreshPublicLiveResults = (token: string, now: number = Date.now()): boolean => {
  const entry = publicLiveCache.get(token);
  return !!entry && now - entry.at < PUBLIC_LIVE_CACHE_TTL_MS;
};

export const getPublicLiveResultsCached = (token: string): Promise<PublicLiveResults | null> => {
  ensureLiveLinkBridge();
  const now = Date.now();
  const entry = publicLiveCache.get(token);
  if (entry && now - entry.at < PUBLIC_LIVE_CACHE_TTL_MS) return entry.promise;
  const promise = getPublicLiveResults(token);
  if (typeof token !== 'string' || token.length > 128) return promise;
  if (publicLiveCache.size >= PUBLIC_LIVE_CACHE_MAX) publicLiveCache.delete(publicLiveCache.keys().next().value as string);
  const fresh = { at: now, promise };
  publicLiveCache.set(token, fresh);
  promise.then(
    (result) => {
      if (result === null && publicLiveCache.get(token) === fresh) publicLiveCache.delete(token);
    },
    () => {
      if (publicLiveCache.get(token) === fresh) publicLiveCache.delete(token);
    }
  );
  return promise;
};

export const getPublicLiveResults = async (token: string): Promise<PublicLiveResults | null> => {
  const form = await findFormByLiveResultsToken(token);
  if (!form) return null;

  const schema: any = (await getFormSchemaFromHocuspocus(form.id)) ?? form.formSchema;
  const responses = await getFormResponses(form.id);
  const questions: PublicLiveQuestion[] = [];

  const pages: any[] = Array.isArray(schema?.pages) ? schema.pages : [];
  for (const page of pages) {
    for (const field of Array.isArray(page?.fields) ? page.fields : []) {
      if (!isShareableField(field)) continue;
      try {
        const config = extractFieldAnalyticsConfig(field);
        const label = resolveLabelForDisplay(field.label, schema) || `Field ${field.id}`;
        const analytics = await getFieldAnalytics(
          form.id,
          field.id,
          field.type,
          label,
          ...analyticsConfigArgs(config, { responses })
        );
        if (field.type === FieldType.MATRIX_FIELD) {
          const matrixRows = toPublicMatrixRows(analytics);
          if (!matrixRows) continue;
          questions.push({ fieldId: field.id, label, type: String(field.type), options: [], rows: matrixRows });
          continue;
        }
        const options = toPublicOptions(analytics);
        if (!options) continue;
        questions.push({ fieldId: field.id, label, type: String(field.type), options });
      } catch (error) {
        logger.warn(`[LiveInsights] skipping public question ${field?.id}`, error);
      }
    }
  }

  return { formTitle: form.title, totalResponses: responses.length, questions };
};
