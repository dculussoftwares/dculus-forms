import { createThrottledPubSub } from '../lib/throttledPubSub.js';
import { responseRepository } from '../repositories/responseRepository.js';
import { logger } from '../lib/logger.js';

// ---------------------------------------------------------------------------
// Live update channel (per-form, coalesced to at most one event per second)
// ---------------------------------------------------------------------------

export interface FieldAnalyticsUpdate {
  formId: string;
  totalResponses: number;
  responseId: string | null;
}

export const LIVE_INSIGHTS_THROTTLE_MS = 1000;

export const liveInsightsPubSub = createThrottledPubSub<FieldAnalyticsUpdate, string>({
  intervalMs: LIVE_INSIGHTS_THROTTLE_MS,
  buildPayload: async (formId, responseId) => ({
    formId,
    totalResponses: await responseRepository.count({ where: { formId, deletedAt: null } }),
    responseId: responseId ?? null,
  }),
});

/** Tell dashboard subscribers a form's responses changed (submit, edit, delete). Never throws. */
export const notifyFormInsightsChanged = (formId: string, responseId?: string): void => {
  try {
    liveInsightsPubSub.publish(formId, responseId);
  } catch (error) {
    logger.warn('[LiveInsights] publish failed', error);
  }
};

