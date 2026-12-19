import { useEffect, useCallback, useRef } from 'react';
import { gql } from '@apollo/client';
import type { TypedDocumentNode } from '@apollo/client';
import { useMutation } from '@apollo/client/react';
import { getOrCreateSessionId, rotateSessionId } from '../lib/sessionId';
import { embedAttribution } from '../lib/embedBridge';
import { trackEvent } from '@dculus/utils';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TRACK_FORM_VIEW: TypedDocumentNode<any, any> = gql`
  mutation TrackFormView($input: TrackFormViewInput!) {
    trackFormView(input: $input) {
      success
    }
  }
`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const UPDATE_FORM_START_TIME: TypedDocumentNode<any, any> = gql`
  mutation UpdateFormStartTime($input: UpdateFormStartTimeInput!) {
    updateFormStartTime(input: $input) {
      success
    }
  }
`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TRACK_FORM_STEP: TypedDocumentNode<any, any> = gql`
  mutation TrackFormStep($input: TrackFormStepInput!) {
    trackFormStep(input: $input) {
      success
    }
  }
`;

interface UseFormAnalyticsOptions {
  formId: string;
  enabled?: boolean;
}

export const useFormAnalytics = ({ formId, enabled = true }: UseFormAnalyticsOptions) => {
  const [trackFormView] = useMutation(TRACK_FORM_VIEW, {
    errorPolicy: 'ignore' // Don't fail form viewing if analytics fails
  });

  const [updateFormStartTime] = useMutation(UPDATE_FORM_START_TIME, {
    errorPolicy: 'ignore' // Don't fail form interaction if analytics fails
  });

  const [trackFormStep] = useMutation(TRACK_FORM_STEP, {
    errorPolicy: 'ignore'
  });

  // Furthest card index already reported by this page load
  const furthestReportedRef = useRef(-1);

  // Settles once this form's view row exists (or tracking it failed). Step progress waits for it:
  // the card renderer reports its first card in a child effect, before the view is tracked, and
  // the step update never creates a row, so an early report would be lost.
  // The session id the view was stored under: step updates must use the same one, since
  // getOrCreateSessionId returns a fresh id per call when localStorage is unavailable
  const viewTrackedRef = useRef<{ formId: string; promise: Promise<void>; settle: () => void; sessionId?: string } | null>(null);
  const viewTrackedFor = useCallback((id: string) => {
    if (viewTrackedRef.current?.formId !== id) {
      let settle: () => void = () => undefined;
      const promise = new Promise<void>((resolve) => {
        settle = resolve;
      });
      viewTrackedRef.current = { formId: id, promise, settle };
    }
    return viewTrackedRef.current;
  }, []);
  useEffect(() => {
    furthestReportedRef.current = -1;
  }, [formId]);

  // Stable reference — getOrCreateSessionId reads/writes localStorage, not React state
  const generateSessionId = useCallback(() => getOrCreateSessionId(), []);

  const trackView = useCallback(async () => {
    if (!enabled || !formId) {
      return;
    }

    try {
      const sessionId = generateSessionId();
      viewTrackedFor(formId).sessionId = sessionId;

      // Gather analytics data. The embed attribution is read at send time
      // rather than captured in a closure, so a `dculus:host` handshake that
      // landed after mount is still reflected here.
      const { embedContext, embedHost } = embedAttribution.get();
      const analyticsData = {
        formId,
        sessionId,
        userAgent: navigator.userAgent,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        language: navigator.language,
        embedContext,
        embedHost
      };

      // Product analytics (OpenPanel): ids only, no respondent data.
      trackEvent('form_viewed', { form_id: formId, embed_context: embedContext });

      // Track the form view
      await trackFormView({
        variables: {
          input: analyticsData
        }
      });

      if (import.meta.env.DEV) console.log('Form view tracked', { formId, sessionId });
    } catch (error) {
      // Silently handle analytics errors to not disrupt form viewing
      console.warn('Analytics tracking failed:', error);
    } finally {
      viewTrackedFor(formId).settle();
    }
  }, [formId, enabled, generateSessionId, trackFormView, viewTrackedFor]);

  const trackFormStartTime = useCallback(async () => {
    if (!enabled || !formId) {
      return;
    }

    try {
      const sessionId = generateSessionId();
      const startedAt = new Date().toISOString();

      // Store start time locally for completion time calculation
      localStorage.setItem(`form_start_time_${sessionId}_${formId}`, startedAt);

      // Update form start time on server
      await updateFormStartTime({
        variables: {
          input: {
            formId,
            sessionId,
            startedAt
          }
        }
      });

      if (import.meta.env.DEV) console.log('Form start time tracked', { formId, sessionId, startedAt });
    } catch (error) {
      // Silently handle analytics errors to not disrupt form interaction
      console.warn('Form start time tracking failed:', error);
    }
  }, [formId, enabled, generateSessionId, updateFormStartTime]);

  /**
   * Card mode: report the furthest card reached. Fire-and-forget, and only when the index moves
   * past what this page load already reported (going back sends nothing).
   */
  const trackStepProgress = useCallback(
    (stepKey: string, stepIndex: number, stepCount: number) => {
      if (!enabled || !formId || stepIndex <= furthestReportedRef.current) return;
      furthestReportedRef.current = stepIndex;
      const view = viewTrackedFor(formId);
      void view.promise
        .then(() =>
          trackFormStep({
            variables: {
              input: { formId, sessionId: view.sessionId ?? generateSessionId(), stepKey, stepIndex, stepCount },
            },
          })
        )
        .catch(() => undefined);
    },
    [enabled, formId, generateSessionId, trackFormStep, viewTrackedFor]
  );

  /**
   * "Submit another response": a new fill is a new view. Rotates the session id, resets the
   * per-view step bookkeeping and records a view under the new id. The server still dedupes
   * per session and rate-limits per client, so this cannot bypass its abuse protection.
   */
  const startNewView = useCallback(async () => {
    if (!enabled || !formId) return;
    rotateSessionId();
    furthestReportedRef.current = -1;
    viewTrackedRef.current = null;
    await trackView();
  }, [enabled, formId, trackView]);

  useEffect(() => {
    if (enabled && formId) {
      // Track the view when the hook is first used
      trackView();
    }
  }, [trackView, enabled, formId]);

  return {
    trackView,
    startNewView,
    trackFormStartTime,
    trackStepProgress
  };
};