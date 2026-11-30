import { useFormResponseStore } from '@dculus/ui';
import { readPrefillAnswers, type FormSchema } from '@dculus/types';
import { buildPageResponses, pruneDraftData, type DraftData } from './draftData';

/**
 * Answers carried by the form link (URL prefill and hidden fields), checked
 * against the form exactly like a restored draft.
 */
export interface ViewerPrefill {
  /** Visible-field values and hidden-field defaults: a saved draft wins over these. */
  answers: DraftData;
  /** Hidden-field values the link itself carries: these win over a saved draft. */
  hiddenFromUrl: DraftData;
  /** What the form holds before the respondent does anything, in draft shape. */
  baseline: DraftData;
}

export const EMPTY_PREFILL: ViewerPrefill = { answers: {}, hiddenFromUrl: {}, baseline: {} };

export function readViewerPrefill(schema: FormSchema, search: string): ViewerPrefill {
  const { answers, hiddenFromUrl } = readPrefillAnswers(schema, search);
  const flat: DraftData = {};
  for (const page of Object.values(buildPageResponses(schema, { ...answers, ...hiddenFromUrl }))) {
    Object.assign(flat, page);
  }
  return { answers, hiddenFromUrl, baseline: pruneDraftData(flat) };
}

/**
 * Puts the link's answers into the response store. Answers already on screen
 * are kept, except hidden-field values the link names, which always apply.
 */
export function seedPrefillIntoStore(schema: FormSchema, prefill: ViewerPrefill): void {
  const store = useFormResponseStore.getState();
  const base = buildPageResponses(schema, prefill.answers);
  const pinned = buildPageResponses(schema, prefill.hiddenFromUrl);
  for (const pageId of new Set([...Object.keys(base), ...Object.keys(pinned)])) {
    store.setPageResponses(pageId, {
      ...base[pageId],
      ...store.getPageResponses(pageId),
      ...pinned[pageId],
    });
  }
}
