/**
 * Answer recall: turning `{{fieldId}}` tokens into a respondent's answers.
 * The token grammar and the reference rules live in @dculus/types (recall.ts).
 */
import {
  FieldType,
  formatAddressValue,
  formatRankingValue,
  formatRecallToken,
  formatStoredTime,
  formatYesNoValue,
  getRecallSourceFields,
  hasRecallTokens,
  replaceRecallTokens,
  type FormField,
  type FormSchema,
  type RecallLocation,
} from '@dculus/types';
import { formatPhoneFieldValue } from './fieldValueFormatters.js';
import { escapeHtml } from './mentionSubstitution.js';

const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const joinList = (value: unknown[]): string =>
  value
    .filter((item) => item !== null && item !== undefined && String(item).trim() !== '')
    .map((item) => String(item).trim())
    .join(', ');

const formatRecallDate = (value: unknown, locale?: string): string => {
  const match = typeof value === 'string' ? CALENDAR_DATE.exec(value.trim()) : null;
  if (!match) return typeof value === 'string' ? value.trim() : '';
  // Built from parts, never `new Date('YYYY-MM-DD')`, which is UTC and shifts the day west of Greenwich
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(date.getTime())) return value as string;
  try {
    return date.toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' });
  } catch {
    return value as string;
  }
};

/**
 * One answer as recall shows it: choice labels as chosen, several choices joined
 * with ", ", dates spelled out, phone numbers spaced, ratings as a number. Anything
 * that can't be quoted (a file upload, an empty answer) is an empty string.
 */
export const formatRecallValue = (
  field: Pick<FormField, 'type'>,
  value: unknown,
  options: { locale?: string } = {}
): string => {
  if (value === null || value === undefined) return '';
  switch (field.type) {
    case FieldType.FILE_UPLOAD_FIELD:
    case FieldType.SIGNATURE_FIELD:
    case FieldType.MATRIX_FIELD:
    case FieldType.RICH_TEXT_FIELD:
    case FieldType.GRID_FIELD:
      return '';
    case FieldType.CHECKBOX_FIELD:
    case FieldType.IMAGE_CHOICE_FIELD:
    case FieldType.SELECT_FIELD:
      return Array.isArray(value) ? joinList(value) : String(value).trim();
    case FieldType.DATE_FIELD:
      return formatRecallDate(value, options.locale);
    case FieldType.PHONE_NUMBER_FIELD:
      return formatPhoneFieldValue(value);
    case FieldType.TIME_FIELD: {
      const timeFormat = (field as { timeFormat?: unknown }).timeFormat;
      return formatStoredTime(value, timeFormat === '24h' ? '24h' : '12h', options.locale);
    }
    case FieldType.YES_NO_FIELD:
      // The field's own button labels, when the caller passes the full field
      return formatYesNoValue(value, field as { yesLabel?: unknown; noLabel?: unknown });
    case FieldType.ADDRESS_FIELD:
      // One line, in display order (street, city, ..., country)
      return formatAddressValue(value);
    case FieldType.RANKING_FIELD:
      // The order the respondent chose: "A > B > C"
      return formatRankingValue(value);
    case FieldType.NUMBER_FIELD:
    case FieldType.SLIDER_FIELD:
    case FieldType.RATING_FIELD: {
      if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
      return String(value).trim();
    }
    default:
      if (Array.isArray(value)) return joinList(value);
      if (typeof value === 'object') return '';
      return String(value).trim();
  }
};

export interface RecallAnswerSource {
  /** The field a token names, or undefined when the form has no such (live) field. */
  getField: (fieldId: string) => Pick<FormField, 'type'> | undefined;
  /** The respondent's current answer. */
  getAnswer: (fieldId: string) => unknown;
  /** True when conditional logic hides the field (or its page); its answer is then not quoted. */
  isHidden?: (fieldId: string) => boolean;
  locale?: string;
}

/**
 * A source over a submitted response's flat answers (fieldId → value), for the
 * respondent's own copies of their answers. Answers stripped by conditional
 * logic are already absent from a submission, so they show as blank.
 */
export const createRecallAnswerSource = (
  schema: Pick<FormSchema, 'pages'> | null | undefined,
  answers: Record<string, unknown> | null | undefined,
  locale?: string,
  location?: RecallLocation
): RecallAnswerSource => {
  const fields = new Map<string, FormField>();
  for (const page of schema?.pages ?? []) {
    for (const field of page.fields ?? []) {
      if (!field.deleted) fields.set(field.id, field);
    }
  }
  const allowedFieldIds = location
    ? new Set(getRecallSourceFields(schema, location).map((field) => field.id))
    : undefined;
  return {
    getField: (fieldId) =>
      allowedFieldIds && !allowedFieldIds.has(fieldId) ? undefined : fields.get(fieldId),
    getAnswer: (fieldId) =>
      allowedFieldIds && !allowedFieldIds.has(fieldId)
        ? undefined
        : answers && Object.prototype.hasOwnProperty.call(answers, fieldId)
          ? answers[fieldId]
          : undefined,
    locale,
  };
};

/** The text a single reference shows. Never the field id: unknown, hidden or empty is blank. */
export const resolveRecallValue = (fieldId: string, source: RecallAnswerSource): string => {
  const field = source.getField(fieldId);
  if (!field || source.isHidden?.(fieldId)) return '';
  return formatRecallValue(field, source.getAnswer(fieldId), { locale: source.locale });
};

/** Plain text with live answers. The result is text, never markup; render it as text. */
export const resolveRecallText = (text: string, source: RecallAnswerSource): string =>
  hasRecallTokens(text) ? replaceRecallTokens(text, (fieldId) => resolveRecallValue(fieldId, source)) : text;

const MENTION_SPAN =
  /<span[^>]{0,500}data-(?:lexical-)?beautiful-mention="true"[^>]{0,500}data-(?:lexical-beautiful-mention-)?value="([A-Za-z0-9_-]{1,64})"[^>]{0,200}>[^<]{0,5000}<\/span>/g;

/** Rich-text mention pills (`@Full name`) become `{{fieldId}}` tokens, so both forms resolve alike. */
export const mentionSpansToRecallTokens = (html: string): string =>
  html.includes('beautiful-mention') ? html.replace(MENTION_SPAN, (_match, fieldId: string) => formatRecallToken(fieldId)) : html;

/** HTML with live answers, each one escaped. HTML without a reference is returned as is. */
export const resolveRecallHtml = (html: string, source: RecallAnswerSource): string => {
  if (!html) return html;
  const tokenized = mentionSpansToRecallTokens(html);
  if (!hasRecallTokens(tokenized)) return html;
  return replaceRecallTokens(tokenized, (fieldId) => escapeHtml(resolveRecallValue(fieldId, source)));
};
