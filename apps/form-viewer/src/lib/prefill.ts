import { createPageDefaultValues, useFormResponseStore } from '@dculus/ui';
import { FieldType, readPrefillAnswers, type FormSchema } from '@dculus/types';
import { buildPageResponses, pruneDraftData, type DraftData } from './draftData';

/**
 * Answers carried by the form link (URL prefill and hidden fields), checked
 * against the form exactly like a restored draft.
 */
export interface ViewerPrefill {
  /** Every answer the form starts with from the link: visible values and hidden-field defaults. */
  answers: DraftData;
  /** Visible-field values from the link. A saved draft replaces these entirely. */
  visibleAnswers: DraftData;
  /** Hidden-field fallbacks for keys the link doesn't name. */
  hiddenDefaults: DraftData;
  /** Hidden-field values the link itself carries: these win over a saved draft. */
  hiddenFromUrl: DraftData;
  /** What the form holds before the respondent does anything, in draft shape. */
  baseline: DraftData;
  /** Field default values the renderer seeds as pages mount, in draft shape. */
  seededDefaults: DraftData;
}

export const EMPTY_PREFILL: ViewerPrefill = {
  answers: {},
  visibleAnswers: {},
  hiddenDefaults: {},
  hiddenFromUrl: {},
  baseline: {},
  seededDefaults: {},
};

const flatten = (pages: Record<string, Record<string, unknown>>): DraftData =>
  Object.assign({}, ...Object.values(pages));

export function readViewerPrefill(schema: FormSchema, search: string): ViewerPrefill {
  const { answers, hiddenFromUrl } = readPrefillAnswers(schema, search);
  const hiddenIds = new Set(
    schema.pages.flatMap((page) => page.fields.filter((f) => f.type === FieldType.HIDDEN_FIELD).map((f) => f.id))
  );
  const visibleAnswers: DraftData = {};
  const hiddenDefaults: DraftData = {};
  for (const [fieldId, value] of Object.entries(answers)) {
    (hiddenIds.has(fieldId) ? hiddenDefaults : visibleAnswers)[fieldId] = value;
  }
  return {
    answers,
    visibleAnswers,
    hiddenDefaults,
    hiddenFromUrl,
    baseline: pruneDraftData(flatten(buildPageResponses(schema, { ...answers, ...hiddenFromUrl }))),
    seededDefaults: pruneDraftData(Object.assign({}, ...schema.pages.map((page) => createPageDefaultValues(page)))),
  };
}

/**
 * The answers to start from: a saved draft replaces the link's visible values
 * entirely (so an answer the respondent cleared stays cleared), while hidden
 * values the link names always apply. `unsaved` are answers typed before the
 * draft could be saved; when `unsavedIsComplete`, they are everything that was
 * on screen (a sign-in carry-over), so link values are not put back either.
 */
export function mergePrefillWithDraft(
  prefill: ViewerPrefill,
  draftData: DraftData | null | undefined,
  unsaved: DraftData = {},
  unsavedIsComplete = false
): DraftData {
  const visibleBase = draftData ?? (unsavedIsComplete ? {} : prefill.visibleAnswers);
  return {
    ...prefill.hiddenDefaults,
    ...visibleBase,
    ...unsaved,
    ...prefill.hiddenFromUrl,
  };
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
