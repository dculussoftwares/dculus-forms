import {
  FieldType,
  PageModeType,
  resolvePageMode,
  resolveResumeKey,
  isAddressObject,
  isCompleteRanking,
  isEmptyAddressValue,
  isStoredTimeValue,
  isTimeInRange,
  isYesNoValue,
  isSliderValueValid,
  normalizeSliderConfig,
  normalizeImageChoiceOptions,
  normalizeImageChoiceMultiple,
  isImageChoiceAnswer,
  normalizeMatrixConfig,
  normalizeAddressConfig,
  normalizeAddressValue,
  normalizeRatingConfig,
  sanitizeMatrixAnswer,
  isSignatureAnswerKeys,
  isMatrixAnswerShape,
  normalizeTimeConfig,
  normalizeUrlValue,
  type FormField,
  type FormSchema,
} from '@dculus/types';

export type DraftData = Record<string, unknown>;
export type PageResponses = Record<string, Record<string, unknown>>;

/** Field types that hold no answer at all. */
const NON_ANSWER_TYPES = new Set<string>([FieldType.RICH_TEXT_FIELD, FieldType.GRID_FIELD]);

const isPrimitiveAnswer = (value: unknown): value is string | number | boolean =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';

const isEmptyAnswer = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === '' ||
  (Array.isArray(value) && value.length === 0) ||
  (typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).length === 0);

export const containsFile = (value: unknown) =>
  typeof File !== 'undefined' &&
  (value instanceof File || (Array.isArray(value) && value.some((item) => item instanceof File)));

/**
 * Reduces the renderer's flat answers to what is worth saving: no empty
 * values (the renderer seeds every field with '' or []) and no File objects.
 * An all-empty form therefore prunes to `{}`, which lets autosave skip the
 * renderer's initial seeding instead of creating an empty draft.
 */
export function pruneDraftData(responses: Record<string, unknown>): DraftData {
  const pruned: DraftData = {};
  for (const [fieldId, value] of Object.entries(responses)) {
    if (isEmptyAnswer(value)) continue;
    if (Array.isArray(value)) {
      // A file field holds the keys of uploaded files and the Files still uploading; only keys keep.
      const kept = containsFile(value) ? value.filter((item) => !(item instanceof File)) : value;
      if (kept.length > 0 && kept.every(isPrimitiveAnswer)) pruned[fieldId] = kept;
      continue;
    }
    if (containsFile(value)) continue;
    if (isPrimitiveAnswer(value)) pruned[fieldId] = value;
    else if (isMatrixAnswerShape(value)) pruned[fieldId] = value;
    // An address answer is an object of text parts
    else if (isAddressObject(value) && !isEmptyAddressValue(value) && Object.values(value).every((part) => typeof part === 'string')) {
      pruned[fieldId] = value;
    }
  }
  return pruned;
}

/** Stable key for "did the answers change since the last save". */
export function draftDataKey(data: DraftData): string {
  return JSON.stringify(Object.keys(data).sort().map((key) => [key, data[key]]));
}

const isResponseFileKey = (key: string) => key.startsWith('files/form-response/') && !key.includes('..');

const hasOptions = (field: FormField): field is FormField & { options: string[] } =>
  Array.isArray((field as { options?: unknown }).options);

/**
 * A saved answer only survives if it still fits the field as the form looks
 * now: the owner may have deleted the field, changed its type, or removed an
 * option since the draft was saved.
 */
function restoreAnswer(field: FormField, value: unknown, keepFiles: boolean): unknown {
  switch (field.type) {
    case FieldType.FILE_UPLOAD_FIELD: {
      // Keys of stored uploads: a submitted response's, or a draft's (files upload when picked).
      // The server checks each key belongs to the form when the answers are submitted.
      if (!Array.isArray(value)) return undefined;
      const keys = value.filter(
        (item): item is string => typeof item === 'string' && (keepFiles || isResponseFileKey(item))
      );
      return keys.length > 0 ? keys : undefined;
    }
    case FieldType.SIGNATURE_FIELD:
      // A drawn signature uploads at submit, so only a submitted response holds a stored key
      return keepFiles && isSignatureAnswerKeys(value) ? value : undefined;
    case FieldType.MATRIX_FIELD: {
      // Only rows and columns that still exist (the owner may have edited the scale since)
      const kept = sanitizeMatrixAnswer(normalizeMatrixConfig(field as { rows?: unknown; columns?: unknown }), value);
      return Object.keys(kept).length > 0 ? kept : undefined;
    }
    case FieldType.CHECKBOX_FIELD: {
      if (!Array.isArray(value) || !hasOptions(field)) return undefined;
      const kept = value.filter((item) => typeof item === 'string' && field.options.includes(item));
      return kept.length > 0 ? kept : undefined;
    }
    case FieldType.RADIO_FIELD:
    case FieldType.SELECT_FIELD:
      return typeof value === 'string' && hasOptions(field) && field.options.includes(value) ? value : undefined;
    case FieldType.NUMBER_FIELD:
      return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
    case FieldType.RATING_FIELD: {
      // A whole number still inside the field's range (the owner may have narrowed it since)
      const { minValue, maxValue } = normalizeRatingConfig(field);
      return typeof value === 'number' && Number.isInteger(value) && value >= minValue && value <= maxValue
        ? value
        : undefined;
    }
    case FieldType.URL_FIELD: {
      // A web address, completed to the stored form (a draft typed before blur may lack https://)
      const url = normalizeUrlValue(value);
      return url ? url : undefined;
    }
    case FieldType.TIME_FIELD: {
      // "HH:mm" still inside the field's window (the owner may have narrowed it since)
      if (!isStoredTimeValue(value)) return undefined;
      return isTimeInRange(value, normalizeTimeConfig(field)) ? value : undefined;
    }
    case FieldType.SLIDER_FIELD:
      // A number still on the slider's grid (the owner may have changed the range or step since)
      return isSliderValueValid(value, normalizeSliderConfig(field)) ? value : undefined;
    case FieldType.IMAGE_CHOICE_FIELD: {
      // Labels that still exist; a single-pick field keeps one (the owner may have switched the mode)
      if (!Array.isArray(value)) return undefined;
      const options = normalizeImageChoiceOptions((field as { options?: unknown }).options, []).options;
      const multiple = normalizeImageChoiceMultiple((field as { multiple?: unknown }).multiple);
      const kept = [...new Set(value.filter((item): item is string => typeof item === 'string' && options.includes(item)))];
      const limited = multiple ? kept : kept.slice(0, 1);
      return limited.length > 0 && isImageChoiceAnswer(limited, { options, multiple }) ? limited : undefined;
    }
    case FieldType.YES_NO_FIELD:
      // Only the stored keys: a draft never holds a boolean or a button label
      return isYesNoValue(value) ? value : undefined;
    case FieldType.ADDRESS_FIELD: {
      // Only the parts the field shows now (the owner may have hidden one since), trimmed and capped
      const address = normalizeAddressValue(value, normalizeAddressConfig(field as { shownParts?: unknown }).shownParts);
      return address === '' ? undefined : address;
    }
    case FieldType.RANKING_FIELD:
      // Only a full ranking of the options as they are now (an option may have been edited since)
      return hasOptions(field) && isCompleteRanking(value, field.options) ? value : undefined;
    default:
      // Text, email, phone and date fields all hold strings.
      return typeof value === 'string' ? value : undefined;
  }
}

/**
 * Maps flat saved answers (a draft, or a submitted response being edited)
 * back onto the form's pages in the shape `useFormResponseStore.setPageResponses`
 * takes, dropping anything stale. `keepFiles` (a submitted response) keeps
 * every stored key, signatures included; a draft keeps only file upload keys
 * in the respondent file path, since files upload when picked.
 */
export function buildPageResponses(
  schema: FormSchema,
  data: DraftData,
  { keepFiles = false }: { keepFiles?: boolean } = {}
): PageResponses {
  const pages: PageResponses = {};
  for (const page of schema.pages) {
    for (const field of page.fields) {
      if (field.deleted || NON_ANSWER_TYPES.has(field.type)) continue;
      if (!Object.prototype.hasOwnProperty.call(data, field.id)) continue;
      const value = restoreAnswer(field, data[field.id], keepFiles);
      if (value === undefined) continue;
      (pages[page.id] ??= {})[field.id] = value;
    }
  }
  return pages;
}

/** The saved page, if it still exists; otherwise the form opens normally. */
export function resolveResumePageId(schema: FormSchema, pageId: string | null | undefined): string | undefined {
  if (!pageId) return undefined;
  return schema.pages.some((page) => page.id === pageId) ? pageId : undefined;
}

/**
 * Mode-aware resume: `saved` is a page id or, when the form was in card mode, a step key. Returns a
 * position valid for the form's current mode (a card key in card mode, a page id otherwise).
 */
export function resolveResumePosition(schema: FormSchema, saved: string | null | undefined): string | undefined {
  return resolveResumeKey(
    schema.pages,
    resolvePageMode(schema.layout) === PageModeType.CARDS ? 'cards' : 'multipage',
    saved
  );
}

/**
 * Respondents editing a submitted response always get the classic paged layout (card mode is for
 * filling in a new response). Returns the same object when the form is not in card mode.
 */
export function classicEditSchema(schema: FormSchema): FormSchema {
  if (resolvePageMode(schema.layout) !== PageModeType.CARDS) return schema;
  return { ...schema, layout: { ...schema.layout, pageMode: PageModeType.MULTIPAGE } };
}
