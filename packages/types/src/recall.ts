import { FieldType, type FormField, type FormPage, type FormSchema } from './index.js';
import { buildPageTree, isLayoutField, pageHasGrid } from './grid.js';

/**
 * Answer recall ("piping"): question text can quote an earlier answer.
 *
 * Text stays a plain string. A reference is a field id between double braces,
 * `{{f8a7Kq2Lm}}`, so a renamed field never breaks it, exports and analytics
 * keep receiving strings, and text without a token is untouched. Calculated
 * fields (#144) are meant to reuse the same token and the same helpers.
 *
 * `index.ts` re-exports this module, so nothing here may touch `FieldType`
 * while the module loads (see prefill.ts).
 */

/** The id part a token may hold; field ids are `f` + 9 random characters, older ones nanoid. */
const TOKEN_SOURCE = '\\{\\{([A-Za-z0-9_-]{1,64})\\}\\}';

const tokenRegex = (): RegExp => new RegExp(TOKEN_SOURCE, 'g');

/** Hard cap on scanned text, so a pathological label can't stall a render. */
const MAX_RECALL_TEXT_LENGTH = 20000;

export const formatRecallToken = (fieldId: string): string => `{{${fieldId}}}`;

export type RecallSegment =
  | { kind: 'text'; text: string }
  | { kind: 'ref'; fieldId: string; raw: string };

/** Cheap pre-check used on hot paths before any parsing. */
export const hasRecallTokens = (text: unknown): text is string => {
  if (typeof text !== 'string' || !text.includes('{{')) return false;
  return tokenRegex().test(text.slice(0, MAX_RECALL_TEXT_LENGTH));
};

/** Splits text into literal text and field references, in order. */
export const parseRecallText = (text: string | null | undefined): RecallSegment[] => {
  if (!text) return [];
  if (!hasRecallTokens(text)) return [{ kind: 'text', text }];
  const segments: RecallSegment[] = [];
  const regex = tokenRegex();
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match.index >= MAX_RECALL_TEXT_LENGTH) break;
    if (match.index > last) segments.push({ kind: 'text', text: text.slice(last, match.index) });
    segments.push({ kind: 'ref', fieldId: match[1], raw: match[0] });
    last = match.index + match[0].length;
  }
  if (last < text.length) segments.push({ kind: 'text', text: text.slice(last) });
  return segments;
};

/** Unique referenced field ids, in order of first appearance. */
export const extractRecallFieldIds = (text: string | null | undefined): string[] => {
  const ids: string[] = [];
  for (const segment of parseRecallText(text)) {
    if (segment.kind === 'ref' && !ids.includes(segment.fieldId)) ids.push(segment.fieldId);
  }
  return ids;
};

// Marks a token that resolved to nothing, so the space next to it can be tidied away
const BLANK = '\uE000';
const BLANK_RUN = `${BLANK}+`;
const COLLAPSE_BLANK_RUNS = new RegExp(`${BLANK}(?:[ \t]*${BLANK})+`, 'g');
// "Nice to meet you, {{name}}!" → "Nice to meet you!": a separator left before closing punctuation goes too
const SEPARATOR_THEN_BLANK = new RegExp(`[,;:] ?${BLANK_RUN}(?=[.!?)]|$)`, 'g');
const BLANK_BEFORE_PUNCTUATION = new RegExp(` ?${BLANK_RUN}(?=[,.!?;:)])`, 'g');
const BLANK_BETWEEN_SPACES = new RegExp(` ${BLANK_RUN} `, 'g');
const BLANK_AT_START = new RegExp(`^${BLANK_RUN} `);
const BLANK_AT_END = new RegExp(` ${BLANK_RUN}$`);
const ANY_BLANK = new RegExp(BLANK, 'g');

/**
 * Replaces every token with what `replace` returns. A token replaced by an
 * empty string takes one neighbouring space with it, so "Thanks {{name}}!"
 * reads "Thanks!" rather than "Thanks !" when there is no answer.
 */
export const replaceRecallTokens = (
  text: string,
  replace: (fieldId: string, raw: string) => string
): string => {
  if (!hasRecallTokens(text)) return text;
  let out = '';
  let hasBlank = false;
  for (const segment of parseRecallText(text)) {
    if (segment.kind === 'text') {
      out += segment.text;
      continue;
    }
    const value = replace(segment.fieldId, segment.raw).replace(ANY_BLANK, '');
    if (value === '') hasBlank = true;
    out += value === '' ? BLANK : value;
  }
  if (!hasBlank) return out;
  return out
    .replace(COLLAPSE_BLANK_RUNS, BLANK)
    .replace(SEPARATOR_THEN_BLANK, '')
    .replace(BLANK_BEFORE_PUNCTUATION, '')
    .replace(BLANK_BETWEEN_SPACES, ' ')
    .replace(BLANK_AT_START, '')
    .replace(BLANK_AT_END, '')
    .replace(ANY_BLANK, '');
};

/* ── Which fields can be quoted ── */

let recallSourceTypes: Set<string> | undefined;
const getRecallSourceTypes = (): Set<string> =>
  (recallSourceTypes ??= new Set<string>([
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
    FieldType.ADDRESS_FIELD,
    FieldType.RANKING_FIELD,
    FieldType.HIDDEN_FIELD,
  ]));

/** Field types whose answer can be quoted. Files, rich text and grids hold nothing quotable. */
export const isRecallSourceType = (type: string): boolean => getRecallSourceTypes().has(type);

export const isRecallSourceField = (field: FormField): boolean =>
  !field.deleted && isRecallSourceType(field.type);

/**
 * Where a piece of recall text sits:
 * - `field`: a field's label, hint, placeholder or rich-text content;
 * - `page`: a page title, shown before any of that page's fields;
 * - `intro`: the welcome screen, shown before any question.
 */
export type RecallLocation =
  | { kind: 'field'; fieldId: string }
  | { kind: 'page'; pageId: string }
  | { kind: 'intro' };

/** A page's live fields in the order a respondent reads them (grid columns left to right). */
export const getPageReadingOrder = (page: FormPage): FormField[] => {
  const fields = page.fields ?? [];
  if (!pageHasGrid(fields)) return fields.filter((field) => !field.deleted && !isLayoutField(field));
  const ordered: FormField[] = [];
  for (const node of buildPageTree(fields)) {
    if (node.kind === 'field') ordered.push(node.field);
    else for (const column of node.columns) ordered.push(...column.fields);
  }
  return ordered;
};

/**
 * Fields whose answer the text at `location` may quote: anything the respondent
 * has already passed (earlier pages, earlier on the same page), plus every hidden
 * field, whose value comes from the link before the form starts.
 */
export const getRecallSourceFields = (
  schema: Pick<FormSchema, 'pages'> | null | undefined,
  location: RecallLocation
): FormField[] => {
  const pages = schema?.pages ?? [];
  const sources: FormField[] = [];
  const hidden: FormField[] = [];
  let reachedLocation = false;

  for (const page of pages) {
    const isLocationPage = location.kind === 'page' && page.id === location.pageId;
    if (isLocationPage) reachedLocation = true;
    for (const field of getPageReadingOrder(page)) {
      if (location.kind === 'field' && field.id === location.fieldId) reachedLocation = true;
      if (!isRecallSourceField(field)) continue;
      if (field.type === FieldType.HIDDEN_FIELD) {
        hidden.push(field);
        continue;
      }
      if (!reachedLocation && location.kind !== 'intro') sources.push(field);
    }
  }
  const selfId = location.kind === 'field' ? location.fieldId : undefined;
  return [...sources, ...hidden].filter((field) => field.id !== selfId);
};

/* ── Problems the builder warns about ── */

export type RecallIssueKind =
  /** The field was deleted; respondents see nothing in its place. */
  | 'deletedField'
  /** No field with this id exists. */
  | 'unknownField'
  /** The field comes later than the text, so it is still empty when shown. */
  | 'forwardReference'
  /** A field quoting its own answer. */
  | 'selfReference'
  /** The field holds nothing quotable (a file upload, rich text, a grid). */
  | 'unsupportedField';

export interface RecallIssue {
  kind: RecallIssueKind;
  fieldId: string;
}

const collectFields = (schema: Pick<FormSchema, 'pages'> | null | undefined): Map<string, FormField> => {
  const byId = new Map<string, FormField>();
  for (const page of schema?.pages ?? []) {
    for (const field of page.fields ?? []) {
      // A live field wins over a deleted one sharing the id
      if (!byId.has(field.id) || byId.get(field.id)?.deleted) byId.set(field.id, field);
    }
  }
  return byId;
};

/** One issue per problematic reference in `text`. Empty when every reference is fine. */
export const findRecallIssues = (
  text: string | null | undefined,
  schema: Pick<FormSchema, 'pages'> | null | undefined,
  location: RecallLocation
): RecallIssue[] => {
  const ids = extractRecallFieldIds(text);
  if (ids.length === 0) return [];
  const fields = collectFields(schema);
  const allowed = new Set(getRecallSourceFields(schema, location).map((field) => field.id));
  const issues: RecallIssue[] = [];
  for (const fieldId of ids) {
    const field = fields.get(fieldId);
    let kind: RecallIssueKind | null = null;
    if (!field) kind = 'unknownField';
    else if (field.deleted) kind = 'deletedField';
    else if (location.kind === 'field' && fieldId === location.fieldId) kind = 'selfReference';
    else if (!isRecallSourceType(field.type)) kind = 'unsupportedField';
    else if (!allowed.has(fieldId)) kind = 'forwardReference';
    if (kind) issues.push({ kind, fieldId });
  }
  return issues;
};

/* ── Readable text for form owners (exports, tables, emails, analytics) ── */

export type RecallLabelSource =
  | Pick<FormSchema, 'pages'>
  | ReadonlyMap<string, string>
  | Readonly<Record<string, string>>;

const RAW_LABEL_CACHE = new WeakMap<object, Map<string, string>>();

/** Every field's raw label by id, deleted fields included (old responses still name them). */
const rawLabelsOf = (source: RecallLabelSource): ReadonlyMap<string, string> => {
  if (source instanceof Map) return source;
  if ('pages' in source && Array.isArray((source as FormSchema).pages)) {
    const cached = RAW_LABEL_CACHE.get(source);
    if (cached) return cached;
    const labels = new Map<string, string>();
    for (const page of (source as FormSchema).pages) {
      for (const field of page.fields ?? []) {
        const label = (field as { label?: unknown }).label;
        if (typeof label === 'string' && (!labels.has(field.id) || !field.deleted)) labels.set(field.id, label);
      }
    }
    RAW_LABEL_CACHE.set(source, labels);
    return labels;
  }
  return new Map(Object.entries(source as Record<string, string>));
};

export const RECALL_UNTITLED_LABEL = 'Untitled question';

/**
 * Turns recall text into something a form owner can read: each token becomes the
 * quoted field's label in brackets, "Thanks [Full name]!". Text without a token is
 * returned unchanged; a token naming no known field is left as it is.
 */
export const resolveLabelForDisplay = (
  text: string | null | undefined,
  source: RecallLabelSource | null | undefined,
  untitledLabel = RECALL_UNTITLED_LABEL
): string => {
  if (typeof text !== 'string') return text ?? '';
  if (!source || !hasRecallTokens(text)) return text;
  const labels = rawLabelsOf(source);
  return text.replace(tokenRegex(), (raw, fieldId: string) => {
    const label = labels.get(fieldId);
    if (label === undefined) return raw;
    // One level deep: a quoted label that itself quotes shows "…" there, so cycles can't recurse
    const flat = label.replace(tokenRegex(), '…').trim();
    return `[${flat || untitledLabel}]`;
  });
};

/**
 * Text with every token removed, for places that can't show a live answer but
 * shouldn't show a bracketed label to a respondent (e.g. a validation message).
 */
export const stripRecallTokens = (text: string): string => replaceRecallTokens(text, () => '');
