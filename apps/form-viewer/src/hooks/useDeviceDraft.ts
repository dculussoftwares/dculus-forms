import { useCallback, useEffect, useRef } from 'react';
import { useFormResponseStore } from '@dculus/ui';
import { draftDataKey, type DraftData } from '../lib/draftData';
import { readCurrentAnswers } from '../lib/pendingAnswers';
import { clearDeviceDraft, writeDeviceDraft } from '../lib/deviceDraft';
import { withoutSeededDefaults } from './useResponseDraft';

/** Quiet period after the last change before the answers are written. */
export const DEVICE_DRAFT_DEBOUNCE_MS = 800;

interface UseDeviceDraftOptions {
  formId: string;
  enabled: boolean;
  /** Answers the form link starts the form with: matching them is not progress. */
  baseline: DraftData;
  /** Field defaults the renderer seeds as pages mount: not progress either. */
  seededDefaults: DraftData;
}

/**
 * Keeps a respondent's answers in this browser while they fill in the form
 * (see lib/deviceDraft.ts): written shortly after each change, on page moves,
 * and when the tab is hidden or closed. A form that only holds what it opened
 * with is not saved, so merely opening a form leaves nothing behind.
 */
export function useDeviceDraft({ formId, enabled, baseline, seededDefaults }: UseDeviceDraftOptions) {
  const pageIdRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef(false);
  const optionsRef = useRef({ formId, baseline, seededDefaults });
  optionsRef.current = { formId, baseline, seededDefaults };

  const write = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    if (!pendingRef.current) return;
    pendingRef.current = false;
    const { formId: id, baseline: base, seededDefaults: defaults } = optionsRef.current;
    if (!id) return;
    const answers = readCurrentAnswers();
    const progressed = draftDataKey(withoutSeededDefaults(answers, defaults, base)) !== draftDataKey(base);
    if (progressed) writeDeviceDraft(id, answers, pageIdRef.current);
    else clearDeviceDraft(id);
  }, []);

  const schedule = useCallback(() => {
    pendingRef.current = true;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(write, DEVICE_DRAFT_DEBOUNCE_MS);
  }, [write]);

  useEffect(() => {
    if (!enabled) return;
    const unsubscribe = useFormResponseStore.subscribe(schedule);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') write();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', write);
    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', write);
      // Turning off (submitting, signing in) keeps the last change rather than dropping it.
      write();
    };
  }, [enabled, schedule, write]);

  /** Remembers the page on screen, so a restore reopens it. */
  const setCurrentPage = useCallback(
    (pageId: string) => {
      if (pageIdRef.current === pageId) return;
      pageIdRef.current = pageId;
      if (enabled) {
        pendingRef.current = true;
        write();
      }
    },
    [enabled, write]
  );

  /** Forgets the saved answers and any write still waiting. */
  const discard = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    pendingRef.current = false;
    pageIdRef.current = null;
    if (optionsRef.current.formId) clearDeviceDraft(optionsRef.current.formId);
  }, []);

  /** Starts tracking from a restored draft's page. */
  const seedPage = useCallback((pageId: string | null) => {
    pageIdRef.current = pageId;
  }, []);

  return { setCurrentPage, discard, seedPage };
}
