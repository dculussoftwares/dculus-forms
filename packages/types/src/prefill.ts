import { FieldType, type FormField, type FormSchema } from './index.js';
import { clampHiddenFieldValue, isReservedPrefillParam, normalizeHiddenParamName } from './hiddenFieldConstants.js';
import { normalizeUrlValue } from './urlConstants.js';
import { normalizeTimeValue } from './timeConstants.js';
import { isSliderValueValid, normalizeSliderConfig } from './sliderConstants.js';

/**
 * URL prefill: a form link can carry answers, `?<key>=<value>`.
 *
 * - A hidden field reads its own `paramName` (or its id when none is set).
 * - Every other prefillable field reads its id.
 * - A checkbox field takes several values: repeat the key, or separate them
 *   with commas.
 *
 * Values are only shaped here. The viewer still runs them through the same
 * checks as a restored draft, so a value that doesn't fit the field (an option
 * that no longer exists, a rating out of range) is dropped, never submitted.
 */

/**
 * Field types a link can fill in. Files can't come from a URL, and display/layout
 * fields hold no answer. Built on first use: index.ts re-exports this module, so
 * FieldType isn't initialised yet while this module loads.
 */
let prefillableTypes: Set<string> | undefined;
const getPrefillableTypes = (): Set<string> =>
  (prefillableTypes ??= new Set<string>([
    FieldType.TEXT_INPUT_FIELD,
    FieldType.TEXT_AREA_FIELD,
    FieldType.EMAIL_FIELD,
    FieldType.NUMBER_FIELD,
    FieldType.SELECT_FIELD,
    FieldType.RADIO_FIELD,
    FieldType.CHECKBOX_FIELD,
    FieldType.DATE_FIELD,
    FieldType.PHONE_NUMBER_FIELD,
    FieldType.RATING_FIELD,
    FieldType.URL_FIELD,
    FieldType.TIME_FIELD,
    FieldType.YES_NO_FIELD,
    FieldType.SLIDER_FIELD,
    FieldType.IMAGE_CHOICE_FIELD,
    FieldType.HIDDEN_FIELD,
  ]));

/** Longest visible answer a link may carry; longer values are dropped, never cut. */
const MAX_PREFILL_TEXT_LENGTH = 5000;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
// Syntax check only, linear-time (no nested quantifiers); the server validates fully on submit
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

export type PrefillAnswers = Record<string, unknown>;

export interface PrefillResult {
  /**
   * Answers to start the form with: values from the link for visible fields,
   * and each hidden field's default value. A respondent's saved draft wins over these.
   */
  answers: PrefillAnswers;
  /**
   * Hidden field values the link itself carries. These win over a saved draft,
   * so a respondent who comes back through a new campaign link is attributed to it.
   */
  hiddenFromUrl: PrefillAnswers;
}

export const isPrefillableField = (field: FormField): boolean =>
  !field.deleted && getPrefillableTypes().has(field.type);

/** The query parameter a field is filled from. */
export const getPrefillParamName = (field: FormField): string => {
  if (field.type === FieldType.HIDDEN_FIELD) {
    return normalizeHiddenParamName((field as { paramName?: unknown }).paramName) ?? field.id;
  }
  return field.id;
};

/**
 * Whether a link can fill this field: a prefillable type whose key isn't one the
 * embed frame reads itself (a field whose id is `mode` must never pick up the
 * frame's own `?mode=`).
 */
export const canPrefillFromLink = (field: FormField): boolean =>
  isPrefillableField(field) && !isReservedPrefillParam(getPrefillParamName(field));

/**
 * Link keys claimed by more than one field (compared ignoring case, as links are
 * read). A link can't carry two answers under one key, so a form with a
 * collision can't get a prefilled link until one of the names changes.
 * Returns the colliding key -> the ids of the fields sharing it.
 */
export const findPrefillParamCollisions = (schema: Pick<FormSchema, 'pages'>): Map<string, string[]> => {
  const byKey = new Map<string, string[]>();
  for (const page of schema.pages ?? []) {
    for (const field of page.fields ?? []) {
      if (!canPrefillFromLink(field)) continue;
      const key = getPrefillParamName(field).toLowerCase();
      byKey.set(key, [...(byKey.get(key) ?? []), field.id]);
    }
  }
  return new Map([...byKey].filter(([, ids]) => ids.length > 1));
};

const optionsOf = (field: FormField): string[] => {
  const options = (field as { options?: unknown }).options;
  return Array.isArray(options) ? options.filter((item): item is string => typeof item === 'string') : [];
};

/** The option a link value names: an exact match first, then ignoring case and surrounding spaces. */
const matchOption = (options: string[], raw: string): string | undefined => {
  const exact = options.find((option) => option === raw);
  if (exact !== undefined) return exact;
  const wanted = raw.trim().toLowerCase();
  return wanted ? options.find((option) => option.trim().toLowerCase() === wanted) : undefined;
};

const isRealDate = (value: string): boolean => {
  if (!DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

/** Shapes raw link values into the answer a field stores, or undefined when they don't fit. */
export const coercePrefillValue = (field: FormField, raws: readonly string[]): unknown => {
  const first = raws.find((raw) => raw !== '');
  switch (field.type) {
    case FieldType.HIDDEN_FIELD:
      return first === undefined ? undefined : clampHiddenFieldValue(first);
    case FieldType.NUMBER_FIELD:
    case FieldType.RATING_FIELD: {
      const text = first?.trim();
      if (!text) return undefined;
      const value = Number(text);
      if (!Number.isFinite(value)) return undefined;
      return field.type === FieldType.RATING_FIELD && !Number.isInteger(value) ? undefined : value;
    }
    case FieldType.SELECT_FIELD:
    case FieldType.RADIO_FIELD:
      return first === undefined ? undefined : matchOption(optionsOf(field), first);
    case FieldType.SLIDER_FIELD: {
      const text = first?.trim();
      if (!text) return undefined;
      const value = Number(text);
      // Only an allowed position: the same rule the widget, the server and a restored draft apply
      return Number.isFinite(value) && isSliderValueValid(value, normalizeSliderConfig(field)) ? value : undefined;
    }
    case FieldType.CHECKBOX_FIELD:
    case FieldType.IMAGE_CHOICE_FIELD: {
      const options = optionsOf(field);
      const picked: string[] = [];
      for (const raw of raws) {
        // An option may itself contain a comma, so try the whole value before splitting it.
        const whole = matchOption(options, raw);
        const parts = whole !== undefined ? [whole] : raw.split(',').map((part) => matchOption(options, part));
        for (const option of parts) {
          if (option !== undefined && !picked.includes(option)) picked.push(option);
        }
      }
      if (field.type === FieldType.IMAGE_CHOICE_FIELD && (field as { multiple?: unknown }).multiple !== true) {
        // A single-pick field takes one answer, whatever the link carries
        return picked.length > 0 ? picked.slice(0, 1) : undefined;
      }
      return picked.length > 0 ? picked : undefined;
    }
    case FieldType.DATE_FIELD: {
      const text = first?.trim();
      return text && isRealDate(text) ? text : undefined;
    }
    case FieldType.URL_FIELD: {
      // Stored exactly as a respondent's own entry would be; anything that isn't a web address is dropped
      const url = normalizeUrlValue(first ?? '');
      return url ? url : undefined;
    }
    case FieldType.TIME_FIELD: {
      const time = normalizeTimeValue(first ?? '');
      return time ? time : undefined;
    }
    case FieldType.YES_NO_FIELD: {
      const answer = first?.trim().toLowerCase();
      if (answer === 'yes' || answer === 'true' || answer === '1') return 'yes';
      if (answer === 'no' || answer === 'false' || answer === '0') return 'no';
      return undefined;
    }
    case FieldType.TEXT_INPUT_FIELD:
    case FieldType.TEXT_AREA_FIELD:
    case FieldType.EMAIL_FIELD:
    case FieldType.PHONE_NUMBER_FIELD: {
      if (first === undefined) return undefined;
      // Too long for the field: drop it rather than cut the respondent's answer short
      const maxLength = (field as { validation?: { maxLength?: unknown } }).validation?.maxLength;
      const limit = typeof maxLength === 'number' && maxLength > 0 ? maxLength : MAX_PREFILL_TEXT_LENGTH;
      if (first.length > Math.min(limit, MAX_PREFILL_TEXT_LENGTH)) return undefined;
      if (field.type === FieldType.EMAIL_FIELD && !EMAIL_PATTERN.test(first.trim())) return undefined;
      return field.type === FieldType.EMAIL_FIELD ? first.trim() : first;
    }
    default:
      return undefined;
  }
};

/** Every value the query string holds for `key`, matching it exactly, else ignoring case. */
const valuesFor = (params: URLSearchParams, lowerKeys: Map<string, string>, key: string): string[] => {
  const exact = params.getAll(key);
  if (exact.length > 0) return exact;
  const actual = lowerKeys.get(key.toLowerCase());
  return actual ? params.getAll(actual) : [];
};

/** Reads the answers a form link carries (`search` is `window.location.search`). */
export const readPrefillAnswers = (schema: Pick<FormSchema, 'pages'>, search: string): PrefillResult => {
  const params = new URLSearchParams(search);
  const lowerKeys = new Map<string, string>();
  params.forEach((_value, key) => {
    if (!lowerKeys.has(key.toLowerCase())) lowerKeys.set(key.toLowerCase(), key);
  });

  const answers: PrefillAnswers = {};
  const hiddenFromUrl: PrefillAnswers = {};
  for (const page of schema.pages ?? []) {
    for (const field of page.fields ?? []) {
      if (!isPrefillableField(field)) continue;
      // A reserved key holds the embed frame's own setting, never an answer
      const raws = canPrefillFromLink(field) ? valuesFor(params, lowerKeys, getPrefillParamName(field)) : [];
      const value = raws.length > 0 ? coercePrefillValue(field, raws) : undefined;
      if (field.type === FieldType.HIDDEN_FIELD) {
        if (value !== undefined) {
          hiddenFromUrl[field.id] = value;
        } else {
          const fallback = (field as { defaultValue?: unknown }).defaultValue;
          if (typeof fallback === 'string' && fallback !== '') answers[field.id] = clampHiddenFieldValue(fallback);
        }
      } else if (value !== undefined) {
        answers[field.id] = value;
      }
    }
  }
  return { answers, hiddenFromUrl };
};

/**
 * Builds the query string (without `?`) for a prefilled link. `values` is keyed
 * by field id; blank values and fields a link can't fill are left out.
 */
export const buildPrefillSearch = (
  schema: Pick<FormSchema, 'pages'>,
  values: Record<string, string | readonly string[] | undefined>
): string => {
  const params = new URLSearchParams();
  for (const page of schema.pages ?? []) {
    for (const field of page.fields ?? []) {
      if (!canPrefillFromLink(field)) continue;
      const value = values[field.id];
      const list = (Array.isArray(value) ? value : [value]).filter(
        (item): item is string => typeof item === 'string' && item.trim() !== ''
      );
      for (const item of list) params.append(getPrefillParamName(field), item);
    }
  }
  return params.toString();
};
