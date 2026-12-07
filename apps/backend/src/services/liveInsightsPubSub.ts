import { createThrottledPubSub } from '../lib/throttledPubSub.js';
import { responseRepository } from '../repositories/responseRepository.js';
import { isAiGeneratedResponse } from './fakeResponseService.js';
import { logger } from '../lib/logger.js';
import { randomUUID } from 'node:crypto';
import { isClusterMode } from '../lib/cluster.js';
import { getRealtimeBus } from '../lib/realtimeBus.js';

// ---------------------------------------------------------------------------
// Live update channel (per-form, coalesced to at most one event per second)
// ---------------------------------------------------------------------------

export interface FieldAnalyticsUpdate {
  formId: string;
  totalResponses: number;
  responseId: string | null;
}

export const LIVE_INSIGHTS_THROTTLE_MS = 1000;

/** Real responses only: same population as the analytics (AI-generated fake responses excluded). */
export const countRealResponses = async (formId: string): Promise<number> =>
  (await responseRepository.listByForm(formId)).filter((response) => !isAiGeneratedResponse(response.metadata)).length;

const localPubSub = createThrottledPubSub<FieldAnalyticsUpdate, string>({
  intervalMs: LIVE_INSIGHTS_THROTTLE_MS,
  buildPayload: async (formId, responseId) => ({
    formId,
    totalResponses: await countRealResponses(formId),
    responseId: responseId ?? null,
  }),
});

// ---------------------------------------------------------------------------
// Cross-replica bridge (cluster mode only; REDIS_URL set)
// ---------------------------------------------------------------------------

export const INSIGHTS_BUS_CHANNEL = 'dculus:insights:changed';
/** Identifies this process so it ignores the echo of its own publishes (already delivered locally). */
export const INSIGHTS_ORIGIN_ID = randomUUID();

let bridge: Promise<() => Promise<void> | void> | null = null;

/** Subscribe once to events from other replicas and feed the local throttled pub/sub. */
export const ensureInsightsBridge = (): void => {
  if (bridge || !isClusterMode()) return;
  bridge = getRealtimeBus()
    .subscribe(INSIGHTS_BUS_CHANNEL, (raw) => {
      try {
        const { o, f, r } = JSON.parse(raw) as { o?: string; f?: string; r?: string };
        if (!f || o === INSIGHTS_ORIGIN_ID) return;
        localPubSub.publish(f, r);
      } catch {
        // malformed message: ignore
      }
    })
    .catch((error) => {
      bridge = null;
      logger.warn('[LiveInsights] bus subscribe failed; live updates are local to this replica', error);
      return () => {};
    });
};

/** Local throttled pub/sub; subscribing also joins the cluster bus when running with Redis. */
export const liveInsightsPubSub: typeof localPubSub = {
  ...localPubSub,
  subscribe: (topic) => {
    ensureInsightsBridge();
    return localPubSub.subscribe(topic);
  },
  close: () => {
    localPubSub.close();
    const current = bridge;
    bridge = null;
    void current?.then((unsubscribe) => unsubscribe()).catch(() => {});
  },
};

/** Tell dashboard subscribers a form's responses changed (submit, edit, delete). Never throws. */
export const notifyFormInsightsChanged = (formId: string, responseId?: string): void => {
  try {
    localPubSub.publish(formId, responseId);
    if (isClusterMode()) {
      void getRealtimeBus().publish(INSIGHTS_BUS_CHANNEL, JSON.stringify({ o: INSIGHTS_ORIGIN_ID, f: formId, r: responseId }));
    }
  } catch (error) {
    logger.warn('[LiveInsights] publish failed', error);
  }
};
