import {
  FieldType,
  FILE_UPLOAD_DEFAULT_MAX_FILES,
  HIDDEN_FIELD_MAX_LENGTH,
  deserializeFormSchema,
  describeAddressIssue,
  evaluateConditions,
  getAddressIssue,
  isCompleteRanking,
  isEmptyAddressValue,
  isLayoutField,
  isStoredTimeValue,
  isStoredUrlValue,
  isTimeInRange,
  isSignatureAnswerKeys,
  MATRIX_MAX_ROWS,
  normalizeMatrixConfig,
  validateMatrixAnswer,
  isYesNoValue,
  isSliderValueValid,
  isImageChoiceAnswer,
  normalizeSliderConfig,
  normalizeImageChoiceOptions,
  normalizeImageChoiceMultiple,
  normalizeRatingConfig,
  normalizeTimeConfig,
  stripRecallTokens,
  type FormField,
  type FormPage,
  type FormResponsesByPage,
} from '@dculus/types';
import { GRAPHQL_ERROR_CODES } from '@dculus/types/graphql.js';
import { parseCalendarDate } from '@dculus/utils';
import { z } from 'zod';
import { createGraphQLError } from '#graphql-errors';
import { isResponseFileKeyForForm } from '../services/responseFiles/responseFileCatalog.js';

/**
 * S04-04: server-side validation of respondent answers against the form's live
 * schema. The viewer validates too, but `submitResponse` is a public mutation
 * callable directly, so every rule the viewer enforces is re-checked here.
 */

const EMAIL_SCHEMA = z.string().email();
const E164_PATTERN = /^\+[1-9]\d{1,14}$/;
const CALENDAR_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

type AnswerField = FormField & Record<string, any>;

const ANSWERABLE_TYPES = new Set<string>([
  FieldType.TEXT_INPUT_FIELD,
  FieldType.TEXT_AREA_FIELD,
  FieldType.EMAIL_FIELD,
  FieldType.NUMBER_FIELD,
  FieldType.SELECT_FIELD,
  FieldType.RADIO_FIELD,
  FieldType.CHECKBOX_FIELD,
  FieldType.DATE_FIELD,
  FieldType.FILE_UPLOAD_FIELD,
  FieldType.PHONE_NUMBER_FIELD,
  FieldType.RATING_FIELD,
  FieldType.URL_FIELD,
  FieldType.TIME_FIELD,
  FieldType.YES_NO_FIELD,
  FieldType.SLIDER_FIELD,
  FieldType.IMAGE_CHOICE_FIELD,
  FieldType.SIGNATURE_FIELD,
  FieldType.MATRIX_FIELD,
  FieldType.ADDRESS_FIELD,
  FieldType.RANKING_FIELD,
  FieldType.HIDDEN_FIELD,
]);

export interface ValidateAnswersOptions {
  formId: string;
  /** Skip "required" and minimum-count rules (work-in-progress data). */
  partial?: boolean;
}

const isEmptyValue = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  value === '' ||
  (Array.isArray(value) && value.length === 0);

const fail = (field: AnswerField, reason: string): never => {
  // A label quoting another answer ({{fieldId}}) is named without the quote
  const label = typeof field.label === 'string' && field.label ? stripRecallTokens(field.label) || 'a field' : 'a field';
  throw createGraphQLError(`Invalid answer for "${label}": ${reason}`, GRAPHQL_ERROR_CODES.BAD_USER_INPUT);
};

const checkText = (field: AnswerField, value: unknown, required: boolean, partial: boolean): void => {
  if (typeof value !== 'string') return fail(field, 'a text value is required');
  const length = value.trim().length;
  const { minLength, maxLength } = field.validation ?? {};
  if (required && length === 0 && !partial) return fail(field, 'this field is required');
  if (length === 0) return;
  if (!partial && typeof minLength === 'number' && minLength > 0 && length < minLength) {
    return fail(field, `must be at least ${minLength} characters`);
  }
  if (typeof maxLength === 'number' && maxLength > 0 && length > maxLength) {
    return fail(field, `cannot exceed ${maxLength} characters`);
  }
};

const checkNumber = (field: AnswerField, value: unknown): void => {
  const numeric = typeof value === 'string' ? Number(value) : value;
  if (typeof numeric !== 'number' || !Number.isFinite(numeric)) return fail(field, 'must be a valid number');
  if (typeof field.min === 'number' && numeric < field.min) return fail(field, `must be at least ${field.min}`);
  if (typeof field.max === 'number' && numeric > field.max) return fail(field, `must be no more than ${field.max}`);
};

// The field was deserialized, so its range is already normalized; re-normalizing keeps this safe
// for any caller that hands in a raw schema object. A rating is stored as a plain whole number.
const checkRating = (field: AnswerField, value: unknown): void => {
  const { minValue, maxValue } = normalizeRatingConfig(field);
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return fail(field, `must be a whole number between ${minValue} and ${maxValue}`);
  }
  if (value < minValue || value > maxValue) {
    return fail(field, `must be between ${minValue} and ${maxValue}`);
  }
};

/** A URL answer is stored exactly as the widget normalizes it, so anything else is rejected, not repaired. */
const checkUrl = (field: AnswerField, value: unknown): void => {
  if (!isStoredUrlValue(value)) return fail(field, 'must be a valid web address starting with http:// or https://');
};

// Same window rules as the class: a bound the stored config can't parse is ignored, and a min after the max wraps midnight.
const checkTime = (field: AnswerField, value: unknown): void => {
  if (!isStoredTimeValue(value)) return fail(field, 'must be a valid time (HH:mm)');
  const { minTime, maxTime } = normalizeTimeConfig(field);
  if (!isTimeInRange(value, { minTime, maxTime })) {
    const window = minTime && maxTime ? `between ${minTime} and ${maxTime}` : minTime ? `at or after ${minTime}` : `at or before ${maxTime}`;
    return fail(field, `must be ${window}`);
  }
};

/** Yes/No is stored as the string 'yes' or 'no': never a boolean and never the button label. */
const checkYesNo = (field: AnswerField, value: unknown): void => {
  if (!isYesNoValue(value)) return fail(field, 'must be yes or no');
};

/** A slider answer is a plain number inside the range on the step grid (config normalized like the class does). */
const checkSlider = (field: AnswerField, value: unknown): void => {
  const config = normalizeSliderConfig(field);
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fail(field, `must be a number between ${config.minValue} and ${config.maxValue}`);
  }
  if (!isSliderValueValid(value, config)) {
    return fail(field, `must be between ${config.minValue} and ${config.maxValue}, in steps of ${config.step}`);
  }
};

/** Image choice is always a list of existing option labels: one entry unless the field allows several. */
const checkImageChoice = (field: AnswerField, value: unknown): void => {
  const config = {
    options: normalizeImageChoiceOptions(field.options, []).options,
    multiple: normalizeImageChoiceMultiple(field.multiple),
  };
  if (!Array.isArray(value)) return fail(field, 'a list of selected options is required');
  if (!isImageChoiceAnswer(value, config)) {
    return fail(field, config.multiple ? 'contains an option that is not available' : 'select a single available option');
  }
};

/**
 * An address is stored exactly as sent: an object holding only the parts the field shows, each a
 * string within its length cap, with every required part filled in (see getAddressIssue). The
 * field's own settings are re-normalized, so a corrupt stored list can't loosen the rules.
 */
const checkAddress = (field: AnswerField, value: unknown, required: boolean, partial: boolean): void => {
  const issue = getAddressIssue(value, { shownParts: field.shownParts, requiredParts: field.requiredParts }, required);
  if (!issue) return;
  // Work-in-progress data may leave required parts empty, but never malformed parts
  if (partial && (issue.code === 'required' || issue.code === 'missingPart')) return;
  return fail(field, describeAddressIssue(issue));
};

/** A ranking is the complete list of the field's options in rank order: no repeats, nothing missing, nothing extra. */
const checkRanking = (field: AnswerField, value: unknown): void => {
  if (!isCompleteRanking(value, field.options)) {
    return fail(field, 'must rank every option exactly once');
  }
};

const checkDate = (field: AnswerField, value: unknown): void => {
  if (typeof value !== 'string' || !CALENDAR_DATE_PATTERN.test(value)) return fail(field, 'must be a valid date');
  const date = parseCalendarDate(value);
  if (Number.isNaN(date.getTime()) || value !== formatCalendar(date)) return fail(field, 'must be a valid date');
  if (field.minDate && date < parseCalendarDate(field.minDate)) return fail(field, 'is before the earliest allowed date');
  if (field.maxDate && date > parseCalendarDate(field.maxDate)) return fail(field, 'is after the latest allowed date');
};

const formatCalendar = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const checkChoice = (field: AnswerField, value: unknown): void => {
  if (typeof value !== 'string') return fail(field, 'a selected option is required');
  if (!Array.isArray(field.options) || !field.options.includes(value)) {
    return fail(field, 'is not one of the available options');
  }
};

const checkCheckbox = (field: AnswerField, value: unknown, required: boolean, partial: boolean): void => {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    return fail(field, 'a list of selected options is required');
  }
  const options: unknown[] = Array.isArray(field.options) ? field.options : [];
  if (value.some((item) => !options.includes(item)) || new Set(value).size !== value.length) {
    return fail(field, 'contains an option that is not available');
  }
  const { minSelections, maxSelections } = field.validation ?? {};
  if (!partial && required && value.length === 0) return fail(field, 'select at least one option');
  if (!partial && value.length > 0 && typeof minSelections === 'number' && value.length < minSelections) {
    return fail(field, `select at least ${minSelections} options`);
  }
  if (typeof maxSelections === 'number' && maxSelections > 0 && value.length > maxSelections) {
    return fail(field, `select at most ${maxSelections} options`);
  }
};

const checkFiles = (field: AnswerField, value: unknown, formId: string, required: boolean, partial: boolean): void => {
  if (!Array.isArray(value)) return fail(field, 'a list of uploaded files is required');
  if (!partial && required && value.length === 0) return fail(field, 'upload at least one file');
  const maxFiles =
    typeof field.maxFiles === 'number' && field.maxFiles > 0 ? field.maxFiles : FILE_UPLOAD_DEFAULT_MAX_FILES;
  if (value.length > maxFiles) return fail(field, `allows a maximum of ${maxFiles} files`);
  if (value.some((key) => !isResponseFileKeyForForm(key, formId))) return fail(field, 'contains an invalid file reference');
};

/**
 * A signature is exactly one stored PNG key for this form: the same upload flow and key check as
 * a file field, but a single file whose key ends in .png. The suffix is only a shape check: the
 * upload step refuses a `.png` name whose bytes aren't a PNG, and consumers that embed the image
 * (PDF) re-verify the bytes before use.
 */
const checkSignature = (field: AnswerField, value: unknown, formId: string, required: boolean, partial: boolean): void => {
  if (!Array.isArray(value)) return fail(field, 'a signature is required');
  if (value.length === 0) {
    if (required && !partial) fail(field, 'please sign this field');
    return;
  }
  if (!isSignatureAnswerKeys(value)) return fail(field, 'must be a single signature image');
  if (!isResponseFileKeyForForm(value[0], formId)) return fail(field, 'contains an invalid file reference');
};

/**
 * A matrix answer is `{ rowId: columnId }`. Rows and columns are the field's own stable ids, and
 * the rules (known ids, one choice per row, required rows) are the shared validateMatrixAnswer.
 */
const checkMatrix = (field: AnswerField, value: unknown, required: boolean, partial: boolean): void => {
  if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length > MATRIX_MAX_ROWS) {
    return fail(field, 'contains a row that is not available');
  }
  const problem = validateMatrixAnswer(normalizeMatrixConfig(field as { rows?: unknown; columns?: unknown }), value, { required, partial });
  if (problem) fail(field, problem);
};

/** A hidden field's value comes from the form link, so only its shape and length are checked. */
const checkHidden = (field: AnswerField, value: unknown): void => {
  if (typeof value !== 'string') return fail(field, 'a text value is required');
  if (value.length > HIDDEN_FIELD_MAX_LENGTH) return fail(field, `cannot exceed ${HIDDEN_FIELD_MAX_LENGTH} characters`);
};

const checkField = (
  field: AnswerField,
  value: unknown,
  required: boolean,
  { formId, partial = false }: ValidateAnswersOptions
): void => {
  // An address with every part blank is an empty answer, like ''
  const blankAddress = field.type === FieldType.ADDRESS_FIELD && isEmptyAddressValue(value);
  if (
    (isEmptyValue(value) || blankAddress) &&
    field.type !== FieldType.CHECKBOX_FIELD &&
    field.type !== FieldType.FILE_UPLOAD_FIELD &&
    field.type !== FieldType.SIGNATURE_FIELD &&
    field.type !== FieldType.MATRIX_FIELD
  ) {
    if (required && !partial) fail(field, 'this field is required');
    return;
  }

  switch (field.type) {
    case FieldType.TEXT_INPUT_FIELD:
    case FieldType.TEXT_AREA_FIELD:
      return checkText(field, value, required, partial);
    case FieldType.EMAIL_FIELD:
      if (typeof value !== 'string' || !EMAIL_SCHEMA.safeParse(value.trim()).success) {
        return fail(field, 'must be a valid email address');
      }
      return;
    case FieldType.PHONE_NUMBER_FIELD:
      if (typeof value !== 'string' || !E164_PATTERN.test(value.trim())) return fail(field, 'must be a valid phone number');
      return;
    case FieldType.NUMBER_FIELD:
      return checkNumber(field, value);
    case FieldType.RATING_FIELD:
      return checkRating(field, value);
    case FieldType.SLIDER_FIELD:
      return checkSlider(field, value);
    case FieldType.IMAGE_CHOICE_FIELD:
      return checkImageChoice(field, value);
    case FieldType.DATE_FIELD:
      return checkDate(field, value);
    case FieldType.URL_FIELD:
      return checkUrl(field, value);
    case FieldType.TIME_FIELD:
      return checkTime(field, value);
    case FieldType.YES_NO_FIELD:
      return checkYesNo(field, value);
    case FieldType.ADDRESS_FIELD:
      return checkAddress(field, value, required, partial);
    case FieldType.RANKING_FIELD:
      return checkRanking(field, value);
    case FieldType.SELECT_FIELD:
    case FieldType.RADIO_FIELD:
      return checkChoice(field, value);
    case FieldType.CHECKBOX_FIELD:
      return checkCheckbox(field, isEmptyValue(value) ? [] : value, required, partial);
    case FieldType.FILE_UPLOAD_FIELD:
      return checkFiles(field, isEmptyValue(value) ? [] : value, formId, required, partial);
    case FieldType.SIGNATURE_FIELD:
      return checkSignature(field, isEmptyValue(value) ? [] : value, formId, required, partial);
    case FieldType.MATRIX_FIELD:
      return checkMatrix(field, isEmptyValue(value) ? {} : value, required, partial);
    case FieldType.HIDDEN_FIELD:
      return checkHidden(field, value);
  }
};

/**
 * Validates `data` against the form schema and returns it without keys that
 * are not live answerable fields (unknown, deleted, layout or display-only).
 * Throws BAD_USER_INPUT on the first violation. Fails closed: a schema that
 * is missing or cannot be read rejects the submission instead of skipping
 * validation.
 */
export function validateResponseAnswers(
  rawSchema: unknown,
  data: Record<string, unknown>,
  options: ValidateAnswersOptions
): Record<string, unknown> {
  const unavailable = () =>
    createGraphQLError('Form schema is unavailable', GRAPHQL_ERROR_CODES.INTERNAL_SERVER_ERROR);

  // Some rows hold the schema as a JSON-encoded string rather than a JSON object.
  let schemaInput: unknown = rawSchema;
  if (typeof schemaInput === 'string') {
    try {
      schemaInput = JSON.parse(schemaInput);
    } catch {
      throw unavailable();
    }
  }
  if (!schemaInput || typeof schemaInput !== 'object') {
    throw unavailable();
  }

  let pages: FormPage[];
  let conditions: ReturnType<typeof deserializeFormSchema>['conditions'];
  try {
    const schema = deserializeFormSchema(schemaInput);
    pages = schema.pages ?? [];
    conditions = schema.conditions;
  } catch {
    throw unavailable();
  }

  const answerable = new Map<string, { field: AnswerField; pageId: string }>();
  for (const page of pages) {
    for (const field of page.fields ?? []) {
      if (field.deleted || isLayoutField(field) || !ANSWERABLE_TYPES.has(field.type)) continue;
      answerable.set(field.id, { field: field as AnswerField, pageId: page.id });
    }
  }

  const byPage: FormResponsesByPage = {};
  const sanitized: Record<string, unknown> = {};
  for (const [fieldId, value] of Object.entries(data)) {
    const entry = answerable.get(fieldId);
    if (!entry) continue;
    sanitized[fieldId] = value;
    (byPage[entry.pageId] ??= {})[fieldId] = value;
  }

  const visibility = evaluateConditions(conditions, byPage, { pages });
  for (const [fieldId, { field, pageId }] of answerable) {
    if (visibility.hiddenFieldIds.has(fieldId) || visibility.hiddenPageIds.has(pageId)) continue;
    // The respondent can't see a hidden field, so not even a logic rule can make it required
    const required =
      field.type !== FieldType.HIDDEN_FIELD &&
      (visibility.requiredOverrides.get(fieldId) ?? !!field.validation?.required);
    checkField(field, sanitized[fieldId], required, options);
  }

  return sanitized;
}
