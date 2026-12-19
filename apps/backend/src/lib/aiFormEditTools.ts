import { tool } from 'ai';
import { z } from 'zod';

const DESIGN_FONT_IDS = [
  'inter', 'roboto', 'poppins', 'lora', 'playfair', 'merriweather',
  'space-grotesk', 'dm-sans', 'noto-sans-tamil', 'mukta-malar', 'system',
] as const;
import {
  ADDRESS_PARTS,
  conditionalRuleSchema,
  encodeMatrixPair,
  getYesNoLabels,
  normalizeMatrixConfig,
  isLayoutField,
  isReservedPrefillParam,
  SLIDER_BOUND_LIMIT,
  computeLogicHealth,
  cleanupRuleReferences,
  normalizeTimeValue,
  sanitizeConditions,
  sanitizeCardOptions,
  type CardOptions,
  type ConditionOperator,
  type ConditionalRule,
  type FormPage,
} from '@dculus/types';
import { generateRandomString, parseEmailList, validateEmailList } from '@dculus/utils';
import { countResponsesPerField, countResponsesReferencingAnyField } from '../services/responseService.js';
import { prisma } from './prisma.js';
import { assertOutboundUrlAllowed, UnsafeUrlError } from './urlGuard.js';
import { createAutomationTools, createRefusingAutomationTool, type AutomationProposal } from './aiAutomationTools.js';
import { createLayoutTools, expandLayoutDeletions, formatPageEntries, isRichTextField, resolveGridTarget } from './aiLayoutTools.js';
import { createBrandSettingsTools, type BrandSettingsOperation } from './aiBrandSettingsTools.js';

// Field type tokens the AI uses (kept in sync with addField's fieldType enum).
const FIELD_TYPE_TOKENS = ['text', 'textarea', 'email', 'number', 'date', 'select', 'radio', 'checkbox', 'file', 'phone', 'rating', 'hidden', 'url', 'time', 'yesNo', 'slider', 'imageChoice', 'signature', 'matrix', 'address', 'ranking'] as const;

// Normalize a stored field type (e.g. 'text_input_field' / 'TEXT_INPUT_FIELD') to the short token.
const STORED_TYPE_TO_TOKEN: Record<string, string> = {
  text_input_field: 'text',  TEXT_INPUT_FIELD: 'text',
  text_area_field: 'textarea', TEXT_AREA_FIELD: 'textarea',
  email_field: 'email',      EMAIL_FIELD: 'email',
  number_field: 'number',    NUMBER_FIELD: 'number',
  date_field: 'date',        DATE_FIELD: 'date',
  select_field: 'select',    SELECT_FIELD: 'select',
  radio_field: 'radio',      RADIO_FIELD: 'radio',
  checkbox_field: 'checkbox', CHECKBOX_FIELD: 'checkbox',
  file_upload_field: 'file', FILE_UPLOAD_FIELD: 'file',
  phone_number_field: 'phone', PHONE_NUMBER_FIELD: 'phone',
  rating_field: 'rating',    RATING_FIELD: 'rating',
  hidden_field: 'hidden',    HIDDEN_FIELD: 'hidden',
  url_field: 'url',          URL_FIELD: 'url',
  time_field: 'time',        TIME_FIELD: 'time',
  yes_no_field: 'yesNo',     YES_NO_FIELD: 'yesNo',
  slider_field: 'slider',    SLIDER_FIELD: 'slider',
  image_choice_field: 'imageChoice', IMAGE_CHOICE_FIELD: 'imageChoice',
  signature_field: 'signature', SIGNATURE_FIELD: 'signature',
  matrix_field: 'matrix',    MATRIX_FIELD: 'matrix',
  address_field: 'address',  ADDRESS_FIELD: 'address',
  ranking_field: 'ranking',  RANKING_FIELD: 'ranking',
};

function findFieldInSchema(
  schema: { pages: any[] },
  fieldId: string
): { pageId: string; field: any } | null {
  for (const page of (schema.pages ?? []) as any[]) {
    const field = (page.fields ?? []).find((f: any) => f.id === fieldId);
    if (field) return { pageId: page.id, field };
  }
  return null;
}

// A slider needs max above min; the builder would otherwise quietly reset an invalid pair to 0-100
const sliderRangeError = (min: number, max: number): { error: string } | null =>
  Math.abs(min) > SLIDER_BOUND_LIMIT || Math.abs(max) > SLIDER_BOUND_LIMIT
    ? { error: `Slider bounds must be between -${SLIDER_BOUND_LIMIT} and ${SLIDER_BOUND_LIMIT} (got ${min} to ${max}). Pick smaller sliderMin and sliderMax values.` }
    : max > min
    ? null
    : { error: `The slider's highest value (${max}) must be greater than its lowest value (${min}). Pick a range where sliderMax is above sliderMin.` };

const CONDITION_OPERATORS_BY_TYPE: Record<string, readonly ConditionOperator[]> = {
  text_input_field: ['equals', 'notEquals', 'contains', 'notContains', 'startsWith', 'endsWith', 'isEmpty', 'isFilled'],
  text_area_field: ['equals', 'notEquals', 'contains', 'notContains', 'startsWith', 'endsWith', 'isEmpty', 'isFilled'],
  email_field: ['equals', 'notEquals', 'contains', 'notContains', 'startsWith', 'endsWith', 'isEmpty', 'isFilled'],
  phone_number_field: ['equals', 'notEquals', 'startsWith', 'isEmpty', 'isFilled'],
  number_field: ['equals', 'notEquals', 'lessThan', 'lessThanOrEqual', 'greaterThan', 'greaterThanOrEqual', 'between', 'isEmpty', 'isFilled'],
  rating_field: ['equals', 'notEquals', 'lessThan', 'lessThanOrEqual', 'greaterThan', 'greaterThanOrEqual', 'between', 'isEmpty', 'isFilled'],
  date_field: ['equals', 'notEquals', 'before', 'after', 'between', 'isEmpty', 'isFilled'],
  select_field: ['equals', 'notEquals', 'isEmpty', 'isFilled'],
  radio_field: ['equals', 'notEquals', 'isEmpty', 'isFilled'],
  checkbox_field: ['contains', 'notContains', 'isEmpty', 'isFilled'],
  file_upload_field: ['isEmpty', 'isFilled'],
  hidden_field: ['equals', 'notEquals', 'contains', 'notContains', 'startsWith', 'endsWith', 'isEmpty', 'isFilled'],
  url_field: ['equals', 'notEquals', 'contains', 'notContains', 'startsWith', 'endsWith', 'isEmpty', 'isFilled'],
  time_field: ['equals', 'notEquals', 'before', 'after', 'isEmpty', 'isFilled'],
  yes_no_field: ['equals', 'notEquals', 'isEmpty', 'isFilled'],
  slider_field: ['equals', 'notEquals', 'lessThan', 'lessThanOrEqual', 'greaterThan', 'greaterThanOrEqual', 'between', 'isEmpty', 'isFilled'],
  image_choice_field: ['contains', 'notContains', 'isEmpty', 'isFilled'],
  signature_field: ['isEmpty', 'isFilled'],
  // "row X is Y": the value names a row and a column (see upsertConditionRule)
  matrix_field: ['equals', 'notEquals', 'isEmpty', 'isFilled'],
  // Address: text rules on the whole address as one line; ranking: choice rules on the top-ranked option
  address_field: ['contains', 'notContains', 'isEmpty', 'isFilled'],
  ranking_field: ['equals', 'notEquals', 'isEmpty', 'isFilled'],
};

/** Normalise a stored field type string to lowercase for map lookups (e.g. 'TEXT_INPUT_FIELD' → 'text_input_field'). */
const normalizeFieldType = (type: unknown): string => String(type ?? '').toLowerCase();
/** Normalise a label or title to lowercase alphanumeric words for fuzzy comparison. */
const normalizeLabel = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Keeps letters and marks from every script, so non-Latin labels (e.g. Tamil "ஆம்" / "இல்லை")
// stay distinct instead of collapsing to an empty string the way normalizeLabel does.
const normalizeUnicodeLabel = (value: string): string =>
  value.normalize('NFC').toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

type MatrixItem = { id: string; label: string };

/** The one item whose label equals `text`: exact (case-insensitive) first, then Unicode-normalised; null when none or ambiguous. */
const findUniqueMatrixItem = (items: MatrixItem[], text: string): MatrixItem | null => {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const exact = items.filter((item) => item.label.trim().toLocaleLowerCase() === trimmed.toLocaleLowerCase());
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const wanted = normalizeUnicodeLabel(trimmed);
  if (wanted === '') return null;
  const loose = items.filter((item) => normalizeUnicodeLabel(item.label) === wanted);
  return loose.length === 1 ? loose[0] : null;
};

/**
 * Parses "<row label>: <column label>". Row labels may themselves contain ':', so each row is
 * tried as a `label + ':'` prefix, longest first.
 */
export const resolveMatrixConditionLabels = (
  config: { rows: MatrixItem[]; columns: MatrixItem[] },
  text: string
): { row: MatrixItem | null; column: MatrixItem | null } => {
  const candidates = [...config.rows].sort((a, b) => b.label.length - a.label.length);
  for (const row of candidates) {
    const prefix = `${row.label.trim()}:`;
    if (!text.trim().toLocaleLowerCase().startsWith(prefix.toLocaleLowerCase())) continue;
    const column = findUniqueMatrixItem(config.columns, text.trim().slice(prefix.length));
    const unique = findUniqueMatrixItem(config.rows, row.label);
    if (column && unique?.id === row.id) return { row, column };
  }
  // Fallback for loosely-written rows (case, punctuation, other scripts): split at each ':'.
  const trimmed = text;
  for (let at = trimmed.indexOf(':'); at >= 0; at = trimmed.indexOf(':', at + 1)) {
    const row = findUniqueMatrixItem(config.rows, trimmed.slice(0, at));
    const column = findUniqueMatrixItem(config.columns, trimmed.slice(at + 1));
    if (row && column) return { row, column };
  }
  return { row: null, column: null };
};

/** Fisher–Yates shuffle into a new array — used to scramble quiz option order. */
const shuffledCopy = <T>(items: readonly T[]): T[] => {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

/** Resolve an AI-supplied field label (or id) without ever guessing a weak match. */
function resolveField(schema: { pages: any[] }, reference: string): any | null {
  // Layout fields have no label; `wanted.includes('')` would otherwise match any reference
  const fields = (schema.pages ?? [])
    .flatMap((page: any) => page.fields ?? [])
    .filter((field: any) => !isLayoutField(field));
  const direct = fields.find((field: any) => field.id === reference);
  if (direct) return direct;
  // Unicode-aware, so non-Latin labels (Tamil) stay distinct; identical to the ASCII rule for English
  const wanted = normalizeUnicodeLabel(reference);
  if (wanted === '') return null;
  const exact = fields.filter((field: any) => normalizeUnicodeLabel(String(field.label ?? '')) === wanted);
  if (exact.length === 1) return exact[0];
  const partial = fields.filter((field: any) => {
    const label = normalizeUnicodeLabel(String(field.label ?? ''));
    // An empty label (blank or symbols only) would be "included" in every reference
    return label !== '' && wanted.length >= 3 && (label.includes(wanted) || wanted.includes(label));
  });
  return partial.length === 1 ? partial[0] : null;
}

// Models (strict structured outputs especially) send null for props they mean to skip. null is
// accepted everywhere below and normalised by normalizeFieldUpdates: placeholder/hint null clears
// the text, every other null leaves the value unchanged (a null label never blanks a label).
const updatesObjectSchema = z.object({
  label: z.string().nullable().optional().describe('New label; null/omit keeps it'),
  required: z.boolean().nullable().optional(),
  placeholder: z.string().nullable().optional().describe('New placeholder; null clears it'),
  hint: z.string().nullable().optional().describe('New hint; null clears it'),
  options: z.array(z.string()).nullable().optional(),
  validation: z.object({
    required: z.boolean().optional(),
    minLength: z.number().nullable().optional(),
    maxLength: z.number().nullable().optional(),
    minSelections: z.number().nullable().optional(),
    maxSelections: z.number().nullable().optional(),
  }).nullable().optional(),
  min: z.number().nullable().optional(),
  max: z.number().nullable().optional(),
  // Rating fields only
  ratingStyle: z.enum(['stars', 'scale']).nullable().optional(),
  minValue: z.union([z.literal(0), z.literal(1)]).nullable().optional(),
  maxValue: z.number().int().min(3).max(10).nullable().optional(),
  lowLabel: z.string().nullable().optional(),
  highLabel: z.string().nullable().optional(),
  minDate: z.string().nullable().optional(),
  maxDate: z.string().nullable().optional(),
  // Time fields only: the earliest and latest allowed answer, "HH:mm" on a 24-hour clock
  // (a min after the max allows a window across midnight, e.g. 22:00 to 02:00)
  minTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional().describe('TIME ONLY: earliest allowed time, 24-hour "HH:mm"'),
  maxTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional().describe('TIME ONLY: latest allowed time, 24-hour "HH:mm"'),
  // Yes/No fields only: the two button labels (the stored answer is always yes or no)
  yesLabel: z.string().max(40).nullable().optional().describe('YES/NO ONLY: text of the Yes button'),
  noLabel: z.string().max(40).nullable().optional().describe('YES/NO ONLY: text of the No button'),
  // Slider fields only (named apart from the rating minValue/maxValue, which are 0/1 and 3-10)
  sliderMin: z.number().nullable().optional().describe('SLIDER ONLY: lowest value (default 0)'),
  sliderMax: z.number().nullable().optional().describe('SLIDER ONLY: highest value, above sliderMin (default 100)'),
  step: z.number().positive().nullable().optional().describe('SLIDER ONLY: step between values (default 1)'),
  showValue: z.boolean().nullable().optional().describe('SLIDER ONLY: show the chosen number above the track'),
  // Image choice only: pictures are added by people in the builder; the AI can only set the mode
  multiple: z.boolean().nullable().optional().describe('IMAGE CHOICE ONLY: true lets respondents pick several options'),
  // Matrix fields only: statements and scale points, as labels (existing ones keep their answers)
  rows: z.array(z.string().max(120)).min(1).max(20).nullable().optional().describe('MATRIX ONLY: row statements'),
  columns: z.array(z.string().max(120)).min(2).max(10).nullable().optional().describe('MATRIX ONLY: scale points, e.g. Strongly disagree..Strongly agree'),
  requireAllRows: z.boolean().nullable().optional().describe('MATRIX ONLY: when required, every row must be answered'),
  allowTyped: z.boolean().nullable().optional().describe('SIGNATURE ONLY: also offer typing a name'),
  // Address fields only: which parts are shown / required (a required part must be shown)
  shownParts: z.array(z.enum(ADDRESS_PARTS)).min(1).nullable().optional().describe('ADDRESS ONLY: parts to show: line1, line2, city, state, postalCode, country'),
  requiredParts: z.array(z.enum(ADDRESS_PARTS)).nullable().optional().describe('ADDRESS ONLY: parts that must be filled in; each must be a shown part'),
  defaultCountry: z.string().max(100).nullable().optional().describe('ADDRESS ONLY: country pre-filled in the country box'),
  // Hidden fields only: the URL parameter that fills the field
  paramName: z
    .string()
    .regex(/^[A-Za-z0-9_.-]{0,64}$/)
    .refine((name) => !isReservedPrefillParam(name), 'Reserved by the embed frame; choose another name')
    .nullable()
    .optional(),
});

// Models sometimes wrap `updates` in a one-element array; unwrap it instead of failing the call.
const updatesSchema = z.preprocess(
  (value) => (Array.isArray(value) && value.length === 1 ? value[0] : value),
  updatesObjectSchema
);

type FieldUpdates = z.infer<typeof updatesObjectSchema>;

// null on these clears the text; on every other "null means unchanged" key it is dropped.
const CLEARED_BY_NULL = new Set(['placeholder', 'hint']);
// Keys whose null already has a meaning downstream (clear a bound/label) and is passed through.
const NULL_PASSES_THROUGH = new Set([
  'min', 'max', 'lowLabel', 'highLabel', 'minDate', 'maxDate', 'minTime', 'maxTime',
  'yesLabel', 'noLabel', 'step', 'shownParts', 'requiredParts', 'defaultCountry', 'paramName',
  // Slider bounds: null = unchanged, handled by prepareFieldUpdates
  'sliderMin', 'sliderMax',
]);

/** Make null handling explicit: placeholder/hint null → '' (clear); label/required/... null → dropped. */
export function normalizeFieldUpdates(updates: FieldUpdates): FieldUpdates {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(updates)) {
    if (value === undefined) continue;
    if (value === null) {
      if (CLEARED_BY_NULL.has(key)) out[key] = '';
      else if (NULL_PASSES_THROUGH.has(key)) out[key] = null;
      continue;
    }
    // An empty label would blank the question; treat it like "leave unchanged"
    if (key === 'label' && typeof value === 'string' && value.trim() === '') continue;
    out[key] = value;
  }
  return out as FieldUpdates;
}

/** What a condition rule is made of, as the AI writes it: labels or ids, resolved by resolveConditionRule. */
const conditionRuleInputSchema = z.object({
  combinator: z.enum(['any', 'all']),
  terms: z.array(z.object({
    field: z.string().min(1).describe('Trigger field label or id'),
    operator: z.enum(['equals', 'notEquals', 'contains', 'notContains', 'startsWith', 'endsWith', 'isEmpty', 'isFilled', 'lessThan', 'greaterThan', 'lessThanOrEqual', 'greaterThanOrEqual', 'before', 'after', 'between']),
    value: z.union([z.string(), z.number(), z.array(z.string())]).optional().describe('Single comparison value — never a list. For a select/radio/checkbox field, use the exact option text. For a date field, use YYYY-MM-DD. For "between" this is the LOWER bound.'),
    valueTo: z.union([z.string(), z.number()]).optional().describe('Only for the "between" operator on number/rating/slider/date fields: the UPPER bound (inclusive, same format as value).'),
  })).min(1),
  actions: z.array(z.union([
    z.object({
      type: z.literal('setFieldVisibility'),
      fields: z.array(z.string().min(1)).min(1).describe('Target field labels or ids'),
      defaultState: z.enum(['hidden', 'visible']).describe('The target\'s state when these terms are NOT matching — see the tool description for how to derive this from "unless"/"except"/"when"/"if" phrasing.'),
    }),
    z.object({ type: z.enum(['requireField', 'unrequireField']), fields: z.array(z.string().min(1)).min(1).describe('Target field labels or ids') }),
    z.object({
      type: z.literal('setPageVisibility'),
      page: z.string().min(1).describe('Target page title or id'),
      defaultState: z.enum(['hidden', 'visible']).describe('Same derivation as setFieldVisibility.defaultState, applied to the page.'),
    }),
    z.object({ type: z.literal('skipToPage'), page: z.string().min(1).describe('Target page title or id') }),
    z.object({ type: z.literal('skipToField'), field: z.string().min(1).describe('Target question label or id (must come after the trigger)') }),
    z.object({ type: z.literal('skipToEnd') }),
  ])).min(1),
});

type ConditionRuleInput = z.infer<typeof conditionRuleInputSchema>;

/**
 * Resolves an AI-written condition (labels or ids) into one validated, sanitised ConditionalRule.
 * Shared by upsertConditionRule (new rule) and proposeConditionChange 'replace' (keeps the id),
 * so both validate operators, option values, dates, times and skip targets the same way.
 */
function resolveConditionRule(
  workingSchema: { pages: any[] },
  { combinator, terms, actions }: ConditionRuleInput,
  options: { id?: string; enabled?: boolean } = {}
): { rule: ConditionalRule } | { error: string } {
  const resolvedTerms = [] as ConditionalRule['terms'];
  for (const term of terms) {
    const field = resolveField(workingSchema, term.field);
    if (!field) return { error: `I couldn't find a unique field matching "${term.field}". Please use the exact field label.` };
    const allowed = CONDITION_OPERATORS_BY_TYPE[normalizeFieldType(field.type)];
    if (!allowed) return { error: `"${field.label ?? term.field}" is a display-only or unsupported field and cannot trigger a condition.` };
    if (!allowed.includes(term.operator)) return { error: `"${term.operator}" is not valid for the ${field.label ?? term.field} field. Choose an operator supported by its field type.` };

    // The evaluator (conditions.ts) never reads array values for ANY field type — every
    // operator (equals/contains/lessThan/etc.) coerces a term value that isn't a plain
    // string/number to null and the term silently never matches. A rule built from an
    // array value would look configured but never fire, so reject it outright rather
    // than accepting a value shape nothing can evaluate.
    if (Array.isArray(term.value)) {
      return { error: `A condition value must be a single value, not a list. Choose one option for "${field.label ?? term.field}".` };
    }

    let resolvedValue = term.value;
    const fieldTypeToken = normalizeFieldType(field.type);
    // A time comparison with no value never matches (conditions.ts), so it would be a dead rule
    if (fieldTypeToken === 'time_field' && term.operator !== 'isEmpty' && term.operator !== 'isFilled'
      && (resolvedValue === undefined || String(resolvedValue).trim() === '')) {
      return { error: `"${term.operator}" needs a 24-hour time like 14:30 for "${field.label ?? term.field}".` };
    }
    if (resolvedValue !== undefined && ['select_field', 'radio_field', 'checkbox_field', 'image_choice_field', 'ranking_field'].includes(fieldTypeToken)) {
      const options = ((field.options ?? []) as unknown[]).map(String);
      const wantedText = String(resolvedValue);
      const uniqueMatch = (normalize: (value: string) => string) => {
        const wanted = normalize(wantedText);
        if (wanted === '') return undefined;
        const found = options.filter((option) => normalize(option) === wanted);
        return found.length === 1 ? found[0] : undefined;
      };
      // Exact first, then forgiving; the Unicode pass keeps non-Latin labels distinct
      const match =
        options.find((option) => option === wantedText) ??
        uniqueMatch(normalizeLabel) ??
        uniqueMatch(normalizeUnicodeLabel);
      if (!match) return { error: `"${String(resolvedValue)}" is not one of the options for "${field.label ?? term.field}" (${options.join(', ')}).` };
      resolvedValue = match;
    } else if (resolvedValue !== undefined && (fieldTypeToken === 'number_field' || fieldTypeToken === 'rating_field' || fieldTypeToken === 'slider_field')) {
      // evaluateNumberTerm silently treats a non-finite value as "never matches" —
      // catch a non-numeric string here instead of creating a dead rule.
      const num = typeof resolvedValue === 'number' ? resolvedValue : Number(resolvedValue);
      if (!Number.isFinite(num)) return { error: `"${String(resolvedValue)}" is not a valid number for "${field.label ?? term.field}".` };
      resolvedValue = num;
    } else if (resolvedValue !== undefined && fieldTypeToken === 'time_field') {
      // Stored times are zero-padded 24-hour "HH:mm" strings compared as text (conditions.ts)
      const time = normalizeTimeValue(String(resolvedValue));
      if (!time) return { error: `"${String(resolvedValue)}" must be a 24-hour time like 14:30 for "${field.label ?? term.field}".` };
      resolvedValue = time;
    } else if (resolvedValue !== undefined && fieldTypeToken === 'yes_no_field') {
      // The stored answer is 'yes' or 'no', never the button label or a boolean
      const wanted = normalizeUnicodeLabel(String(resolvedValue));
      const labels = getYesNoLabels(field);
      const yesWords = ['yes', 'true', normalizeUnicodeLabel(labels.yes)];
      const noWords = ['no', 'false', normalizeUnicodeLabel(labels.no)];
      if (wanted === '') return { error: `"${String(resolvedValue)}" must be yes or no for "${field.label ?? term.field}".` };
      if (yesWords.includes(wanted) && !noWords.includes(wanted)) resolvedValue = 'yes';
      else if (noWords.includes(wanted) && !yesWords.includes(wanted)) resolvedValue = 'no';
      else return { error: `"${String(resolvedValue)}" must be yes or no for "${field.label ?? term.field}".` };
    } else if (resolvedValue !== undefined && fieldTypeToken === 'matrix_field') {
      // "row X is Y": the model writes "<row label>: <column label>"; the stored rule is `rowId:columnId`
      const config = normalizeMatrixConfig(field);
      const { row, column } = resolveMatrixConditionLabels(config, String(resolvedValue));
      if (!row || !column) {
        return { error: `Use "<row>: <column>" for "${field.label ?? term.field}". Rows: ${config.rows.map((r) => r.label).join(', ')}. Columns: ${config.columns.map((c) => c.label).join(', ')}.` };
      }
      resolvedValue = encodeMatrixPair(row.id, column.id);
    } else if (resolvedValue !== undefined && fieldTypeToken === 'date_field') {
      // Stored dates are plain 'YYYY-MM-DD' strings compared lexicographically
      // (conditions.ts evaluateDateTerm) — any other format never matches.
      const isoMatch = /^\d{4}-\d{2}-\d{2}/.exec(String(resolvedValue));
      if (!isoMatch) return { error: `"${String(resolvedValue)}" must be a date in YYYY-MM-DD format for "${field.label ?? term.field}".` };
      resolvedValue = isoMatch[0];
    }

    // "between" needs both bounds, in the same shape the evaluator reads (finite numbers / YYYY-MM-DD)
    let resolvedValueTo: string | number | undefined;
    if (term.operator === 'between') {
      const label = field.label ?? term.field;
      if (resolvedValue === undefined || String(resolvedValue).trim() === '' || term.valueTo === undefined || String(term.valueTo).trim() === '') {
        return { error: `"between" needs both a lower bound (value) and an upper bound (valueTo) for "${label}".` };
      }
      if (fieldTypeToken === 'date_field') {
        const isoTo = /^\d{4}-\d{2}-\d{2}/.exec(String(term.valueTo));
        if (!isoTo) return { error: `"${String(term.valueTo)}" must be a date in YYYY-MM-DD format for "${label}".` };
        resolvedValueTo = isoTo[0];
      } else {
        const numTo = typeof term.valueTo === 'number' ? term.valueTo : Number(term.valueTo);
        if (!Number.isFinite(numTo)) return { error: `"${String(term.valueTo)}" is not a valid number for "${label}".` };
        resolvedValueTo = numTo;
      }
    }

    resolvedTerms.push({
      fieldId: field.id,
      operator: term.operator,
      ...(resolvedValue !== undefined && { value: resolvedValue }),
      ...(resolvedValueTo !== undefined && { valueTo: resolvedValueTo }),
    });
  }

  const resolvedActions: ConditionalRule['actions'] = [];
  for (const action of actions) {
    if (action.type === 'setFieldVisibility') {
      const fieldIds: string[] = [];
      for (const reference of action.fields) {
        const field = resolveField(workingSchema, reference);
        if (!field) return { error: `I couldn't find a unique target field matching "${reference}". Please use the exact field label.` };
        fieldIds.push(field.id);
      }
      // defaultState 'hidden' means the target is hidden until a showField rule matches;
      // 'visible' means it's shown until a hideField rule matches — see conditions.ts
      // evaluateConditions doc comment. The model states the outcome it wants (defaultState);
      // this is the single place that maps it to the actual stored action type, removing the
      // show/hide-verb judgement call that was previously left to the model and was the
      // dominant source of backwards ("hide unless") rules.
      resolvedActions.push({ type: action.defaultState === 'hidden' ? 'showField' : 'hideField', fieldIds });
    } else if (action.type === 'skipToEnd') {
      resolvedActions.push({ type: 'skipToEnd' });
    } else if (action.type === 'skipToField') {
      const field = resolveField(workingSchema, action.field);
      if (!field) return { error: `I couldn't find a unique target field matching "${action.field}". Please use the exact field label.` };
      // The evaluator ignores a target that is not after the trigger (the latest term field),
      // so refuse it here instead of proposing a rule that silently does nothing
      const order = (workingSchema.pages ?? [])
        .flatMap((page: any) => page.fields ?? [])
        .filter((candidate: any) => !candidate.deleted)
        .map((candidate: any) => candidate.id as string);
      const triggerPos = Math.max(...resolvedTerms.map((term) => order.indexOf(term.fieldId)));
      if (order.indexOf(field.id) <= triggerPos) {
        return { error: `"${action.field}" must come after the question the rule checks. Pick a later question to skip to.` };
      }
      resolvedActions.push({ type: 'skipToField', fieldId: field.id });
    } else if ('fields' in action) {
      const fieldIds: string[] = [];
      for (const reference of action.fields) {
        const field = resolveField(workingSchema, reference);
        if (!field) return { error: `I couldn't find a unique target field matching "${reference}". Please use the exact field label.` };
        fieldIds.push(field.id);
      }
      resolvedActions.push({ type: action.type, fieldIds });
    } else {
      const allPages: any[] = workingSchema.pages ?? [];
      let matchingPages = allPages.filter((candidate: any) => candidate.id === action.page || normalizeLabel(String(candidate.title ?? '')) === normalizeLabel(action.page));
      // "Last Page" / "Page 3" name a position, not a title: resolve them against the pages that exist
      // (never by creating a page, which would change the form instead of proposing a rule)
      if (matchingPages.length === 0) {
        const positional = /^(?:the\s+)?(last|final|first)(?:\s+page)?$/i.exec(action.page.trim()) ?? /^page\s+(\d+)$/i.exec(action.page.trim());
        if (positional) {
          const word = positional[1].toLowerCase();
          const target = word === 'first' ? allPages[0] : word === 'last' || word === 'final' ? allPages[allPages.length - 1] : allPages[Number(word) - 1];
          matchingPages = target ? [target] : [];
        }
      }
      if (matchingPages.length === 0) return { error: `I couldn't find a page matching "${action.page}". Use the exact title of an EXISTING page, or "last page". Do not add a page to satisfy a rule.` };
      if (matchingPages.length > 1) return { error: `"${action.page}" matches multiple pages. Please use the exact page title to disambiguate.` };
      const page = matchingPages[0];
      if (action.type === 'setPageVisibility') {
        resolvedActions.push({ type: action.defaultState === 'hidden' ? 'showPage' : 'hidePage', pageId: page.id });
      } else {
        // The evaluator only skips forward; an earlier or same page would be accepted and then ignored
        const pageIndex = allPages.indexOf(page);
        const triggerPage = Math.max(...resolvedTerms.map((term) => allPages.findIndex((candidate: any) => (candidate.fields ?? []).some((f: any) => f.id === term.fieldId))));
        if (pageIndex <= triggerPage) {
          return { error: `"${action.page}" is not after the page of the question the rule checks, and skips only go forward. Pick a later page, or tell the user no skip is possible. Do not add a page.` };
        }
        resolvedActions.push({ type: 'skipToPage', pageId: page.id });
      }
    }
  }

  const rule = {
    id: options.id ?? `condition-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    enabled: options.enabled ?? true,
    combinator,
    terms: resolvedTerms,
    actions: resolvedActions,
  };
  // conditionalRuleSchema gives a clear final shape check; sanitizeConditions is the
  // non-negotiable trust boundary used by persisted conditional logic too.
  if (!conditionalRuleSchema.safeParse(rule).success) return { error: 'The proposed condition is invalid and was not created.' };
  const sanitized = sanitizeConditions([rule]);
  if (!sanitized?.[0]) return { error: 'The proposed condition did not pass validation and was not created.' };
  return { rule: sanitized[0] };
}

// ── Existing conditional logic, described for the model ─────────────────────
// Rules store ids; the model and the user think in labels, so every rule is summarised with
// field labels and page titles, and the Logic tab's own health checks name its problems.

type LogicSchema = { pages: any[]; conditions?: ConditionalRule[] };

const OPERATOR_WORDS: Record<ConditionOperator, string> = {
  equals: 'is', notEquals: 'is not', contains: 'contains', notContains: 'does not contain',
  startsWith: 'starts with', endsWith: 'ends with', isEmpty: 'is empty', isFilled: 'is filled',
  lessThan: 'is less than', greaterThan: 'is greater than',
  lessThanOrEqual: 'is at most', greaterThanOrEqual: 'is at least', before: 'is before', after: 'is after',
  between: 'is between',
};

// The verb, plus the target's resting state for show/hide (the model needs it to write a replace
// with the right defaultState).
const ACTION_WORDS: Record<ConditionalRule['actions'][number]['type'], string> = {
  showField: 'show {t} (hidden until this matches)',
  hideField: 'hide {t} (shown until this matches)',
  showPage: 'show page {t} (hidden until this matches)',
  hidePage: 'hide page {t} (shown until this matches)',
  skipToPage: 'skip to page {t}',
  skipToField: 'skip to {t}',
  skipToEnd: 'skip to the end of the form (hides every later question and page)',
  requireField: 'make {t} required',
  unrequireField: 'make {t} optional',
};

/** Form text is user data: one line, quoted, bounded. */
const quoteLabel = (value: unknown): string =>
  JSON.stringify(String(value ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 80));

/** The pages as logic health sees them: AI-visible fields plus grid groups a rule may target. */
const logicPagesOf = (schema: LogicSchema): FormPage[] =>
  (schema.pages ?? []).map((page: any) => ({
    ...page,
    // Grids are in `fields` too (layout blocks are AI-visible); list each id once
    fields: [
      ...(page.fields ?? []).filter((field: any) => !(page.layoutFields ?? []).some((layout: any) => layout.id === field?.id)),
      ...(page.layoutFields ?? []),
    ],
  })) as unknown as FormPage[];

function logicNames(schema: LogicSchema) {
  const fields = new Map<string, any>();
  const layoutIds = new Set<string>();
  const pages = new Map<string, string>();
  (schema.pages ?? []).forEach((page: any, index: number) => {
    pages.set(page.id, page.title ? quoteLabel(page.title) : `"Page ${index + 1}"`);
    for (const field of page.fields ?? []) fields.set(field.id, field);
    for (const layout of page.layoutFields ?? []) layoutIds.add(layout.id);
  });
  const field = (id: string): string => {
    if (layoutIds.has(id)) return 'a group of questions';
    const found = fields.get(id);
    if (!found || found.deleted) return '[deleted question]';
    return found.label ? quoteLabel(found.label) : '[untitled question]';
  };
  const page = (id: string): string => pages.get(id) ?? '[deleted page]';
  return { fields, field, page };
}

/** "If "Contact method" is "Phone" then show "Phone" (hidden until this matches)". */
export function describeConditionRule(rule: ConditionalRule, schema: LogicSchema): string {
  const names = logicNames(schema);
  const terms = rule.terms.map((term) => {
    const operator = OPERATOR_WORDS[term.operator] ?? term.operator;
    if (term.value === undefined || term.value === '') return `${names.field(term.fieldId)} ${operator}`;
    const value = Array.isArray(term.value) ? term.value.join(', ') : String(term.value);
    if (term.operator === 'between') {
      return `${names.field(term.fieldId)} ${operator} ${quoteLabel(value)} and ${quoteLabel(term.valueTo ?? '')} (inclusive)`;
    }
    return `${names.field(term.fieldId)} ${operator} ${quoteLabel(value)}`;
  });
  const actions = rule.actions.map((action) => {
    const targets = 'fieldIds' in action
      ? action.fieldIds.map(names.field).join(', ')
      : action.type === 'skipToField'
      ? names.field(action.fieldId)
      : action.type === 'skipToEnd'
      ? ''
      : names.page(action.pageId);
    return (ACTION_WORDS[action.type] ?? action.type).replace('{t}', targets);
  });
  return `If ${terms.join(rule.combinator === 'all' ? ' and ' : ' or ')} then ${actions.join('; ')}`;
}

/** Each rule's problems in plain words, from the same health checks the Logic tab shows. */
export function describeConditionProblems(schema: LogicSchema): Map<string, string[]> {
  const conditions = schema.conditions ?? [];
  const names = logicNames(schema);
  const health = computeLogicHealth(conditions, logicPagesOf(schema));
  const problems = new Map<string, string[]>();
  const add = (ruleId: string, text: string) => problems.set(ruleId, [...(problems.get(ruleId) ?? []), text]);
  for (const issue of health.issues) {
    if (issue.kind === 'brokenReference') {
      const ruleId = issue.ruleIds[0];
      if ((issue.detail.missingFieldIds ?? []).length > 0) add(ruleId, 'uses a question that was deleted');
      if ((issue.detail.missingPageIds ?? []).length > 0) add(ruleId, 'uses a page that was deleted');
      for (const stale of issue.detail.staleOptionValues ?? []) {
        add(ruleId, `checks for ${quoteLabel(stale.value)}, which is no longer an option of ${names.field(stale.fieldId)}`);
      }
    } else if (issue.kind === 'circular') {
      for (const ruleId of issue.ruleIds) {
        const others = issue.ruleIds.filter((id) => id !== ruleId);
        add(ruleId, others.length > 0
          ? `forms a loop with rule ${others.join(', ')}: they change the questions each other checks`
          : 'changes the same question it checks, so it loops');
      }
    } else if (issue.kind === 'backwardReference') {
      add(issue.ruleIds[0], 'changes a question or page that comes before the question it checks, so respondents may already be past it');
    } else if (issue.kind === 'backwardSkip') {
      add(issue.ruleIds[0], 'skips to its own page or an earlier one, so the skip never happens (skips only go forward)');
    } else if (issue.kind === 'duplicateRule') {
      for (const ruleId of issue.ruleIds) {
        add(ruleId, `is identical to ${issue.ruleIds.filter((id) => id !== ruleId).join(', ')}: the same trigger and the same effect`);
      }
    } else if (issue.kind === 'unreachableField' && issue.detail.fieldId) {
      for (const ruleId of issue.ruleIds) {
        add(ruleId, `${names.field(issue.detail.fieldId)} can never be shown: it is hidden until a rule shows it, and no rule that shows it can ever match`);
      }
    }
  }
  return problems;
}

export type ToolTier = 'full' | 'core' | 'minimal';

// Plugin (integration) types the AI may propose. Mirrors the handlers registered in
// apps/backend/src/plugins/ that have stable, AI-describable config shapes.
// quiz-grading is deprecated (native quiz mode replaces it — see Form Settings → Quiz) and is
// deliberately excluded so the AI stops proposing a plugin type the API no longer accepts.
const AI_PLUGIN_TYPES = ['webhook', 'email'] as const;

/** Most fields one updateFieldsBatch call may change (keeps a single tool call's input bounded). */
export const MAX_BATCH_ITEMS = 60;

export function createFormEditTools(
  schema: { pages: any[]; conditions?: ConditionalRule[] },
  opts?: {
    includeReadTools?: boolean; formId?: string; toolTier?: ToolTier; canManagePlugins?: boolean; cardFormsEnabled?: boolean; currentUserEmail?: string; gridLayoutEnabled?: boolean;
    /** Brand kit + settings tools (aiBrandSettingsTools.ts): the turn's organisation, the caller's member role and form permission. */
    organizationId?: string; memberRole?: string; formPermission?: string;
  }
) {
  const includeReadTools = opts?.includeReadTools !== false;
  const formId = opts?.formId;
  const toolTier = opts?.toolTier ?? 'full';
  // Plugins send data to external systems — createFormPlugin requires form OWNER access, so
  // the plugin tools are only offered when the caller's resolved permission allows using them.
  const canManagePlugins = opts?.canManagePlugins === true;
  // Card forms are gated in the builder by a runtime flag the backend can't read; the client sends
  // it. When off, the builder discards style changes, so the tool must refuse them rather than let
  // the model report a switch that never happens. Defaults to on for callers that don't pass it.
  const cardFormsEnabled = opts?.cardFormsEnabled !== false;
  // Grid authoring has its own builder flag (VITE_ENABLE_GRID_LAYOUT), sent by the client the same way.
  const gridLayoutEnabled = opts?.gridLayoutEnabled !== false;
  // Brand kits and form settings live in Postgres: their tools propose, the builder applies via GraphQL
  const brandSettings = createBrandSettingsTools({
    formId,
    organizationId: opts?.organizationId,
    memberRole: opts?.memberRole,
    formPermission: opts?.formPermission,
  });
  const totalFields = (schema.pages ?? []).reduce((n: number, p: any) => n + (p.fields?.length ?? 0), 0);
  const totalPages = (schema.pages ?? []).length;
  const totalConditionRules = (schema.conditions ?? []).length;

  // Deep-clone so in-turn mutations don't corrupt the shared schema cache, and so later tool
  // calls in the same AI turn (e.g. removePage after relocateField) see accurate field counts.
  const workingSchema: LogicSchema = JSON.parse(JSON.stringify(schema));

  /**
   * Normalises one updates object and validates slider ranges against workingSchema. `commit`
   * records the accepted slider range so later tool calls in this turn validate against it.
   */
  const prepareFieldUpdates = (
    fieldIds: string[],
    rawUpdates: FieldUpdates
  ): { updates: FieldUpdates; commit: () => void } | { error: string } => {
    // A null slider bound means "leave it unchanged", the same as leaving it out, so the range
    // that is checked is the range that gets applied
    const { sliderMin: rawMin, sliderMax: rawMax, ...restUpdates } = normalizeFieldUpdates(rawUpdates);
    const sliderMin = rawMin ?? undefined;
    const sliderMax = rawMax ?? undefined;
    const updates = {
      ...restUpdates,
      ...(sliderMin !== undefined && { sliderMin }),
      ...(sliderMax !== undefined && { sliderMax }),
    } as FieldUpdates;
    const sliders: any[] = [];
    if (sliderMin !== undefined || sliderMax !== undefined) {
      for (const fieldId of fieldIds) {
        const existing = findFieldInSchema(workingSchema, fieldId)?.field;
        if (existing?.type !== 'slider_field' && existing?.type !== 'SLIDER_FIELD') continue;
        const rangeError = sliderRangeError(
          sliderMin ?? existing.minValue ?? 0,
          sliderMax ?? existing.maxValue ?? 100
        );
        if (rangeError) return rangeError;
        sliders.push(existing);
      }
    }
    return {
      updates,
      commit: () => {
        for (const existing of sliders) {
          if (sliderMin !== undefined) existing.minValue = sliderMin;
          if (sliderMax !== undefined) existing.maxValue = sliderMax;
        }
      },
    };
  };

  // Per-field response count for delete/convert warnings (0 when formId is unavailable).
  const responseCountFor = async (fieldId: string): Promise<number> => {
    if (!formId) return 0;
    const counts = await countResponsesPerField(formId, [fieldId]);
    return counts[fieldId] ?? 0;
  };

  const readTools = {
    listFields: tool({
      description:
        'List form fields in compact format: p1 "Title" [id:pageId]: fieldId|type|"label"|req/opt. Omit pageId to list all pages.',
      inputSchema: z.object({
        pageId: z.string().optional().describe('Filter to this page; omit to list all pages'),
      }),
      execute: async ({ pageId }) => {
        const pages: any[] = workingSchema.pages ?? [];
        const filtered = pageId ? pages.filter((p: any) => p.id === pageId) : pages;

        const TYPE_MAP: Record<string, string> = {
          text_input_field: 'text',  TEXT_INPUT_FIELD: 'text',
          text_area_field: 'ta',     TEXT_AREA_FIELD: 'ta',
          email_field: 'email',      EMAIL_FIELD: 'email',
          number_field: 'num',       NUMBER_FIELD: 'num',
          date_field: 'date',        DATE_FIELD: 'date',
          select_field: 'select',    SELECT_FIELD: 'select',
          radio_field: 'radio',      RADIO_FIELD: 'radio',
          checkbox_field: 'check',   CHECKBOX_FIELD: 'check',
          file_upload_field: 'file', FILE_UPLOAD_FIELD: 'file',
          phone_number_field: 'phone', PHONE_NUMBER_FIELD: 'phone',
          rating_field: 'rating',    RATING_FIELD: 'rating',
          hidden_field: 'hidden',    HIDDEN_FIELD: 'hidden',
          url_field: 'url',          URL_FIELD: 'url',
          time_field: 'time',        TIME_FIELD: 'time',
          yes_no_field: 'yesNo',     YES_NO_FIELD: 'yesNo',
          slider_field: 'slider',    SLIDER_FIELD: 'slider',
          image_choice_field: 'imageChoice', IMAGE_CHOICE_FIELD: 'imageChoice',
          signature_field: 'signature', SIGNATURE_FIELD: 'signature',
          matrix_field: 'matrix',    MATRIX_FIELD: 'matrix',
          address_field: 'address',  ADDRESS_FIELD: 'address',
          ranking_field: 'ranking',  RANKING_FIELD: 'ranking',
        };

        return {
          summary: `${pages.length} page${pages.length !== 1 ? 's' : ''} total`,
          pages: filtered.map((p: any) => {
            const pi = pages.indexOf(p) + 1;
            // Layout blocks are listed (grids, rich text) with each grid child marked @gridId:column
            const fields = formatPageEntries(
              p.fields ?? [],
              (f: any) => `${f.id}|${TYPE_MAP[f.type] ?? f.type}|"${f.label}"|${(f.required ?? false) ? 'req' : 'opt'}`,
              (value) => `"${String(value ?? '')}"`
            ).join(', ');
            return `p${pi} "${p.title ?? `Page ${pi}`}" [id:${p.id}]: ${fields || '(empty)'}`;
          }),
        };
      },
    }),

    getField: tool({
      description:
        'Get field details (placeholder, hint, options, validation, pageId). Call before updating to see current values.',
      inputSchema: z.object({
        fieldId: z.string().describe('The field ID from listFields'),
      }),
      execute: async ({ fieldId }) => {
        for (const page of (workingSchema.pages ?? []) as any[]) {
          const field = (page.fields ?? []).find((f: any) => f.id === fieldId);
          if (field) {
            return {
              pageId: page.id,
              id: field.id,
              type: field.type,
              label: field.label,
              required: field.required ?? false,
              placeholder: field.placeholder ?? null,
              hint: field.hint ?? null,
              options: field.options ?? null,
              validation: field.validation ?? null,
              ...(isRichTextField(field) && { content: field.content ?? '' }),
              ...(isLayoutField(field) && { columnWidths: field.columnWidths ?? null }),
              ...(field.gridId && { gridId: field.gridId, column: (field.gridColumn ?? 0) + 1 }),
            };
          }
        }
        return { error: `Field ${fieldId} not found` };
      },
    }),
  };

  const mutationTools = {
    addField: tool({
      description:
        'Create a NEW field on a page. ALWAYS use this for "add/create/insert" requests — never repurpose existing fields via updateFields. insertAfterFieldId positions it; null appends at end.',
      inputSchema: z.object({
        pageId: z.string().describe('ID of the page to add the field to'),
        insertAfterFieldId: z.string().nullable().describe('Insert after this field ID; null to append'),
        fieldType: z.enum(['text', 'textarea', 'email', 'number', 'date', 'select', 'radio', 'checkbox', 'file', 'phone', 'rating', 'hidden', 'url', 'time', 'yesNo', 'slider', 'imageChoice', 'signature', 'matrix', 'address', 'ranking']),
        label: z.string().describe('The question/label shown to users'),
        required: z.boolean(),
        placeholder: z.string().nullable(),
        options: z.array(z.string()).nullable().describe('For select/radio/checkbox/imageChoice/ranking only (imageChoice needs 2-12 labels; people add the pictures later; ranking needs 2-20 options to put in order); null otherwise'),
        ratingStyle: z
          .enum(['stars', 'scale'])
          .nullable()
          .optional()
          .describe('RATING ONLY: "stars" (default) or "scale" (numbered buttons). Omit for other types.'),
        ratingMin: z
          .union([z.literal(0), z.literal(1)])
          .nullable()
          .optional()
          .describe('RATING scale only: first number, 0 or 1. Stars always start at 1. Use ratingStyle "scale" with ratingMin 0 and ratingMax 10 for an NPS question.'),
        ratingMax: z
          .number()
          .int()
          .min(3)
          .max(10)
          .nullable()
          .optional()
          .describe('RATING ONLY: highest value, 3-10 (default 5)'),
        lowLabel: z.string().nullable().optional().describe('RATING ONLY: short label under the lowest value, e.g. "Not likely"'),
        highLabel: z.string().nullable().optional().describe('RATING ONLY: short label under the highest value, e.g. "Very likely"'),
        minTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional().describe('TIME ONLY: earliest allowed time, 24-hour "HH:mm" (a min after the max spans midnight)'),
        maxTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional().describe('TIME ONLY: latest allowed time, 24-hour "HH:mm"'),
        yesLabel: z.string().max(40).nullable().optional().describe('YES/NO ONLY: text of the Yes button, e.g. "I agree". Default "Yes".'),
        noLabel: z.string().max(40).nullable().optional().describe('YES/NO ONLY: text of the No button. Default "No".'),
        sliderMin: z.number().nullable().optional().describe('SLIDER ONLY: lowest value (default 0)'),
        sliderMax: z.number().nullable().optional().describe('SLIDER ONLY: highest value, above sliderMin (default 100)'),
        sliderStep: z.number().positive().nullable().optional().describe('SLIDER ONLY: step between values (default 1)'),
        multiple: z.boolean().nullable().optional().describe('IMAGE CHOICE ONLY: true lets respondents pick several options (default one)'),
        rows: z.array(z.string().max(120)).min(1).max(20).nullable().optional().describe('MATRIX ONLY: row statements, e.g. ["Service", "Price"]'),
        columns: z.array(z.string().max(120)).min(2).max(10).nullable().optional().describe('MATRIX ONLY: scale points, e.g. ["Poor", "Fair", "Good", "Excellent"]. Default is a 5-point agreement scale.'),
        requireAllRows: z.boolean().nullable().optional().describe('MATRIX ONLY: when required, every row must be answered (default true)'),
        allowTyped: z.boolean().nullable().optional().describe('SIGNATURE ONLY: also let respondents type their name (default true)'),
        shownParts: z.array(z.enum(ADDRESS_PARTS)).min(1).nullable().optional().describe('ADDRESS ONLY: parts to show, default all: line1, line2, city, state, postalCode, country'),
        requiredParts: z.array(z.enum(ADDRESS_PARTS)).nullable().optional().describe('ADDRESS ONLY: parts that must be filled in (default line1, city, country); each must be shown'),
        defaultCountry: z.string().max(100).nullable().optional().describe('ADDRESS ONLY: country pre-filled in the country box'),
        paramName: z
          .string()
          .regex(/^[A-Za-z0-9_.-]{1,64}$/)
          .refine((name) => !isReservedPrefillParam(name), 'Reserved by the embed frame; choose another name')
          .nullable()
          .optional()
          .describe('HIDDEN ONLY: URL parameter that fills the field, e.g. "utm_source". Hidden fields are never shown to respondents.'),
        correctAnswers: z
          .array(z.string())
          .nullable()
          .optional()
          .describe(
            'QUIZ ONLY: exact label(s) of the correct option(s), verbatim from "options" (one for radio, 2+ for checkbox). Sets the answer key automatically and reshuffles the options so the answer is not always first. Omit / null for non-graded fields.'
          ),
        gridId: z.string().nullable().optional().describe('Put the new field in this grid (from the context or createGrid); omit for the top level'),
        column: z.number().int().nullable().optional().describe('With gridId: 1-based grid column'),
      }),
      execute: async ({ correctAnswers, gridId, column, ...rawArgs }) => {
        // A grid target becomes the stored 0-based gridColumn on the op
        let args: typeof rawArgs & { gridId?: string; gridColumn?: number } = rawArgs;
        if (gridId) {
          const target = resolveGridTarget(workingSchema, rawArgs.pageId, gridId, column, gridLayoutEnabled);
          if ('error' in target) return target;
          args = { ...rawArgs, insertAfterFieldId: null, gridId, gridColumn: target.gridColumn };
        }
        if (args.fieldType === 'slider') {
          const rangeError = sliderRangeError(args.sliderMin ?? 0, args.sliderMax ?? 100);
          if (rangeError) return rangeError;
        }
        let key = (correctAnswers ?? []).filter((a) => (args.options ?? []).includes(a));
        // A single-pick image choice has exactly one correct option
        if (args.fieldType === 'imageChoice' && args.multiple !== true) key = key.slice(0, 1);
        if (key.length === 0) return { type: 'ADD_FIELD' as const, ...args };
        // Reshuffle so the keyed answer isn't predictably first (labels stay valid).
        const options =
          args.options && args.options.length > 1 ? shuffledCopy(args.options) : args.options;
        return { type: 'ADD_FIELD' as const, ...args, options, correctAnswers: key };
      },
    }),

    updateFields: tool({
      description:
        'Update existing fields. Use ONLY for explicit edits ("rename", "change options", "make required") — never for "add" requests. Pass multiple fieldIds to apply the SAME updates to each; for different values per field use updateFieldsBatch. Set placeholder/hint to null to clear them. text: validation.min/maxLength. number: min/max. date: minDate/maxDate. rating: ratingStyle/minValue/maxValue/lowLabel/highLabel.',
      inputSchema: z.object({
        fieldIds: z.array(z.string()).min(1).describe('IDs of all fields to update (min 1)'),
        updates: updatesSchema,
      }),
      execute: async (args) => {
        // A result that says "applied" for ids that are not in the form would let the reply claim
        // a rename that never happened, so unknown ids fail the whole call instead
        const unknown = args.fieldIds.filter((id) => !findFieldInSchema(workingSchema, id));
        if (unknown.length > 0) {
          return { error: `Unknown field ids: ${[...new Set(unknown)].join(', ')}. Use ids from the form context. Nothing was changed.` };
        }
        const prepared = prepareFieldUpdates(args.fieldIds, args.updates);
        if ('error' in prepared) return prepared;
        prepared.commit();
        return { type: 'UPDATE_FIELDS' as const, ...args, updates: prepared.updates };
      },
    }),

    updateFieldsBatch: tool({
      description:
        'Update many fields at once, each with DIFFERENT values (e.g. translate or reword the whole form). One call, one item per field. Keep every {{fieldId}} recall token exactly; when translating, translate options too. Same updates shape as updateFields.',
      inputSchema: z.object({
        items: z
          .array(z.object({ fieldId: z.string().describe('Field ID from the context'), updates: updatesSchema }))
          .min(1)
          .max(MAX_BATCH_ITEMS)
          .describe(`One entry per field (max ${MAX_BATCH_ITEMS}); split larger forms into several calls`),
      }),
      execute: async ({ items }) => {
        const unknown = items.map((item) => item.fieldId).filter((id) => !findFieldInSchema(workingSchema, id));
        if (unknown.length > 0) {
          return { error: `Unknown field ids: ${[...new Set(unknown)].join(', ')}. Use ids from the form context. Nothing was changed.` };
        }
        // Validate every item before committing any, so a bad item never half-applies the batch
        const prepared: Array<{ fieldId: string; updates: FieldUpdates; commit: () => void }> = [];
        for (const item of items) {
          const result = prepareFieldUpdates([item.fieldId], item.updates);
          if ('error' in result) return { error: `${item.fieldId}: ${result.error} Nothing was changed.` };
          prepared.push({ fieldId: item.fieldId, ...result });
        }
        for (const entry of prepared) entry.commit();
        return {
          type: 'UPDATE_FIELDS_BATCH' as const,
          items: prepared.map(({ fieldId, updates }) => ({ fieldId, updates })),
        };
      },
    }),

    removeFields: tool({
      description:
        'PROPOSAL: propose removing fields. Does NOT delete — user must confirm in the card. Say "will be deleted once confirmed", never "deleted". Batch: pass multiple fieldIds.',
      inputSchema: z.object({
        fieldIds: z.array(z.string()).min(1).describe('IDs of all fields to remove (min 1)'),
      }),
      execute: async ({ fieldIds }) => {
        // A grid takes its questions with it (the builder's delete), so they are listed too
        const expanded = expandLayoutDeletions(workingSchema, fieldIds);
        const allIds = expanded.map((item) => item.fieldId);
        const counts = formId ? await countResponsesPerField(formId, allIds) : {};
        const fields = expanded.map(({ fieldId, kind, columns, label }) => {
          const found = findFieldInSchema(workingSchema, fieldId);
          return {
            fieldId,
            label: label ?? found?.field?.label ?? fieldId,
            responseCount: counts[fieldId] ?? 0,
            ...(kind && { kind }),
            ...(columns !== undefined && { columns }),
          };
        });
        return { type: 'PROPOSE_DELETE_FIELDS' as const, fields };
      },
    }),

    relocateField: tool({
      description:
        'Move or copy a field between pages (not for same-page reordering — use reorder). For merge/consolidate: relocate ALL fields first, THEN removePage on empty source pages.',
      inputSchema: z.object({
        fieldId: z.string().describe('The field ID — get it from listFields'),
        targetPageId: z.string().describe('Destination page ID — get it from listFields'),
        insertAfterFieldId: z.string().nullable().describe('Insert after this field ID on the target page; null to append'),
        mode: z.enum(['move', 'copy']).describe('"move" relocates the field; "copy" duplicates it'),
      }),
      execute: async (args) => {
        if (args.mode === 'move') {
          // Reflect the move in workingSchema so subsequent tools (e.g. removePage) see
          // accurate field counts instead of the stale pre-move snapshot.
          for (const page of workingSchema.pages as any[]) {
            const idx = (page.fields ?? []).findIndex((f: any) => f.id === args.fieldId);
            if (idx !== -1) {
              const [field] = page.fields.splice(idx, 1);
              const targetPage = workingSchema.pages.find((p: any) => p.id === args.targetPageId);
              if (targetPage) {
                if (!targetPage.fields) targetPage.fields = [];
                if (args.insertAfterFieldId) {
                  const insertIdx = targetPage.fields.findIndex((f: any) => f.id === args.insertAfterFieldId);
                  targetPage.fields.splice(insertIdx + 1, 0, field);
                } else {
                  targetPage.fields.push(field);
                }
              }
              break;
            }
          }
        }
        return { type: 'RELOCATE_FIELD' as const, ...args };
      },
    }),

    reorder: tool({
      description:
        'Reorder fields (scope "fields", pageId required) or pages (scope "pages"). Pass all ids in the new desired order.',
      inputSchema: z.object({
        scope: z.enum(['fields', 'pages']).describe('"fields" reorders fields on a page; "pages" reorders pages'),
        ids: z.array(z.string()).describe('All IDs in the new desired order'),
        pageId: z.string().optional().describe('Required when scope="fields": the page whose fields are reordered'),
      }),
      execute: async (args) => {
        if (args.scope === 'fields' && !args.pageId) {
          return { error: 'pageId is required when scope is "fields"' };
        }
        // Mirror the new order into workingSchema (as move/addPage do), so later tool calls in
        // this turn — e.g. the skipToField "after the trigger" check — see the order the client
        // applies. Ids not listed keep their relative order after the listed ones.
        const byOrder = <T extends { id: string }>(items: T[]): T[] => {
          const rank = (id: string) => {
            const index = args.ids.indexOf(id);
            return index === -1 ? args.ids.length : index;
          };
          return items
            .map((item, index) => ({ item, index }))
            .sort((a, b) => rank(a.item.id) - rank(b.item.id) || a.index - b.index)
            .map(({ item }) => item);
        };
        if (args.scope === 'pages') {
          workingSchema.pages = byOrder(workingSchema.pages ?? []);
        } else {
          const page = (workingSchema.pages ?? []).find((candidate: any) => candidate.id === args.pageId);
          if (page) page.fields = byOrder(page.fields ?? []);
        }
        return { type: 'REORDER' as const, ...args };
      },
    }),

    updateLayout: tool({
      description: 'Update intro, CTA, brand tokens, pageMode, card options.',
      inputSchema: z.object({
        content: z.string().optional().describe('HTML intro: <h1> title + <p> description only'),
        customCTAButtonName: z.string().optional().describe('Short CTA button label, max 4 words'),
        tokens: z
          .object({
            primaryColor: z.string().optional().describe('Brand colour as #RRGGBB'),
            surfaceColor: z.string().optional().describe('Light page/card background as #RRGGBB'),
            headingFont: z.enum(DESIGN_FONT_IDS).optional(),
            bodyFont: z.enum(DESIGN_FONT_IDS).optional(),
            radius: z.enum(['none', 'sm', 'md', 'lg', 'pill']).optional(),
            inputStyle: z.enum(['outlined', 'filled', 'underline']).optional(),
            buttonStyle: z.enum(['solid', 'outline', 'soft']).optional(),
          })
          .optional()
          .describe('Brand look: colour, fonts, corner radius, input and button style'),
        pageMode: z
          .enum(['multipage', 'cards'])
          .optional()
          .describe('Form style: "multipage" classic pages, "cards" one question at a time'),
        cards: z
          .object({
            autoAdvance: z.boolean().optional().describe('Advance automatically after a single-choice answer'),
            showQuestionNumbers: z.boolean().optional().describe('Show the question number on each card'),
            showQuestionList: z.boolean().optional().describe('Show a Questions button that lets respondents open a list of the questions and jump back to earlier ones (default off)'),
            progressStyle: z.enum(['bar', 'fraction', 'none']).optional().describe('Footer progress: bar with "X of Y", "X of Y" only, or hidden'),
          })
          .optional()
          .describe('Card mode options; only meaningful with pageMode "cards"'),
      }),
      execute: async ({ cards, ...rest }) => {
        if (!cardFormsEnabled && (rest.pageMode !== undefined || cards !== undefined)) {
          return {
            error:
              'Form style (one question at a time) is not available in this workspace. Nothing was changed; tell the user.',
          };
        }
        // A form that follows a brand kit takes its style from the kit, as in the builder
        if (rest.tokens && Object.keys(rest.tokens).length > 0) {
          const refusal = await brandSettings.tokenEditRefusal();
          if (refusal) return refusal;
        }
        // Same sanitizer the collaboration server and viewer use; garbage is dropped, not forwarded.
        const cardOptions = cards === undefined ? undefined : sanitizeCardOptions(cards);
        return { type: 'UPDATE_LAYOUT' as const, ...rest, ...(cardOptions ? { cards: cardOptions } : {}) };
      },
    }),

    renamePage: tool({
      description: 'Rename a page. Get the pageId from listFields.',
      inputSchema: z.object({
        pageId: z.string().describe('The page ID from listFields'),
        newTitle: z.string().max(50).describe('New title for the page'),
      }),
      execute: async (args) => {
        const page = (workingSchema.pages ?? []).find((candidate: any) => candidate.id === args.pageId);
        if (!page) return { error: `Page ${args.pageId} not found. Use a pageId from listFields. Nothing was changed.` };
        if (args.newTitle.trim() === '') return { error: 'The new page title cannot be empty. Nothing was changed.' };
        page.title = args.newTitle;
        return { type: 'RENAME_PAGE' as const, ...args };
      },
    }),

    addPage: tool({
      description:
        'Add a page. Use the returned pageId for subsequent addField calls on this page — never invent a page ID. insertAfterPageId positions it; null appends.',
      inputSchema: z.object({
        title: z.string().max(50).describe('Title for the new page'),
        insertAfterPageId: z.string().nullable().describe('Insert after this page ID; null to append at end'),
      }),
      execute: async (args) => {
        const pageId = `p${generateRandomString(9)}`;
        const newPage = { id: pageId, title: args.title, fields: [] };
        if (args.insertAfterPageId) {
          const insertIdx = workingSchema.pages.findIndex((p: any) => p.id === args.insertAfterPageId);
          workingSchema.pages.splice(insertIdx + 1, 0, newPage);
        } else {
          workingSchema.pages.push(newPage);
        }
        return { type: 'ADD_PAGE' as const, pageId, ...args };
      },
    }),

    removePage: tool({
      description:
        'PROPOSAL: propose deleting a page + all its fields. Does NOT delete — user must confirm. Cannot remove the last page. For merges: relocate all fields off the page first.',
      inputSchema: z.object({
        pageId: z.string().describe('The page ID from listFields'),
      }),
      execute: async ({ pageId }) => {
        const pages = (workingSchema.pages ?? []) as any[];
        if (pages.length <= 1) return { error: 'Cannot remove the last page' };
        const page = pages.find((p) => p.id === pageId);
        if (!page) return { error: `Page ${pageId} not found` };
        const fieldIds = (page.fields ?? []).map((f: any) => f.id);
        const responseCount = formId
          ? await countResponsesReferencingAnyField(formId, fieldIds)
          : 0;
        return {
          type: 'PROPOSE_DELETE_PAGE' as const,
          pageId,
          pageTitle: page.title ?? 'Untitled page',
          fieldCount: fieldIds.length,
          responseCount,
            ...(fieldIds.length > 0 && {
            warning: `This page has ${fieldIds.length} field(s) that will be permanently deleted. If you are merging pages, call relocateField for each field first, then call removePage on the now-empty page.`,
          }),
        };
      },
    }),

    navigateToPage: tool({
      description:
        'Navigate canvas to a page. Call BEFORE editing fields on a page the user is not currently viewing.',
      inputSchema: z.object({
        pageId: z.string().describe('The page ID to navigate to — get it from listFields'),
      }),
      execute: async ({ pageId }) => ({ type: 'NAVIGATE_TO_PAGE' as const, pageId }),
    }),

    proposeValidation: tool({
      description:
        'PROPOSAL: suggest validation rules for user review. Never apply validation via updateFields directly — always use this tool for user confirmation.',
      inputSchema: z.object({
        suggestions: z.array(
          z.object({
            fieldId: z.string(),
            fieldLabel: z.string(),
            fieldType: z.string(),
            validation: z
              .object({
                minLength: z.number().nullable().optional(),
                maxLength: z.number().nullable().optional(),
                minSelections: z.number().nullable().optional(),
                maxSelections: z.number().nullable().optional(),
              })
              .optional(),
            min: z.number().nullable().optional(),
            max: z.number().nullable().optional(),
            required: z.boolean().optional(),
          })
        ),
        rationale: z.string().describe('Brief explanation of why these rules were chosen'),
      }),
      execute: async (args) => ({ type: 'PROPOSE_VALIDATION' as const, ...args }),
    }),

    proposeFieldTypeChange: tool({
      description:
        'PROPOSAL: convert a field to a different type. Does NOT apply — user must confirm. Converting deletes the field and creates a new one; existing responses will NOT carry over. Make this clear to the user.',
      inputSchema: z.object({
        fieldId: z.string().describe('The field ID to convert — get it from listFields'),
        newFieldType: z.enum(FIELD_TYPE_TOKENS).describe('The target field type'),
      }),
      execute: async ({ fieldId, newFieldType }) => {
        const found = findFieldInSchema(workingSchema, fieldId);
        if (!found) return { error: `Field ${fieldId} not found` };
        const currentType = STORED_TYPE_TO_TOKEN[found.field.type] ?? found.field.type;
        if (currentType === newFieldType) {
          return { error: `Field is already a ${newFieldType} field` };
        }
        return {
          type: 'PROPOSE_FIELD_TYPE_CHANGE' as const,
          fieldId,
          label: found.field.label ?? fieldId,
          currentType,
          newFieldType,
          responseCount: await responseCountFor(fieldId),
        };
      },
    }),

    /**
     * AI tool: converts a natural-language condition description into a single
     * `ConditionalRule` proposal.  The rule is returned as `PROPOSE_CONDITION_RULE`
     * and must be explicitly accepted by the user — it is never auto-applied.
     * Field and page references are resolved by label/title or id; every proposed
     * rule is validated by `conditionalRuleSchema` and sanitised by
     * `sanitizeConditions` before being returned.
     */
    upsertConditionRule: tool({
      description:
        'PROPOSAL: turn ONE described condition into ONE ready-to-review rule. Never apply it directly. When the request describes several independent conditions (separate "Show A when X. Show B when Y." sentences, each with its own trigger), call this tool ONCE PER CONDITION: never merge them into one rule with ANDed terms and combined targets, that would hide every target unless all the triggers hold. Use several terms only when ONE rule really needs several answers together (AND) or alternatives (OR). ONLY for in-form logic (show/hide/require fields or pages, skip ahead). NEVER for emails, notifications, webhooks or other automations: a rule cannot send anything, so do not propose one as a stand-in. '+
        'Terms may identify trigger fields by their visible label or id; targets may identify fields/pages by label/title or id. Use only operators appropriate for each trigger field type. Rich text/display-only fields cannot be triggers. Terms are ALWAYS written exactly as the description states — never invert an operator (e.g. equals -> notEquals) to compensate for "unless"/"except" phrasing; that phrasing is handled entirely by defaultState below, not by the terms.\n\n' +
        'setFieldVisibility/setPageVisibility take a defaultState instead of a show/hide verb — this is deliberate: do NOT try to translate the description\'s verb into an action name yourself, answer the defaultState question below and the system derives the correct mechanics.\n' +
        'defaultState = the state of X when these terms are NOT matching (its normal/starting state, before any relevant answer is given) — NOT the state while the terms match:\n' +
        '  * "Hide X unless P" / "Hide X except (when) P" / "Only show X if/when P"  -> defaultState "hidden" (the stated verb IS the normal state; "unless/except" carves out the one case where it flips)\n' +
        '  * "Show X unless P" / "Show X except (when) P" / "Only hide X if/when P"  -> defaultState "visible" (same reasoning, opposite verb)\n' +
        '  * "Hide X when P" / "Hide X if P" (no unless/except/only)                -> defaultState "visible" (X is normally shown; P is what triggers hiding it)\n' +
        '  * "Show X when P" / "Show X if P" (no unless/except/only)                -> defaultState "hidden" (X is normally hidden; P is what triggers showing it)\n' +
        'requireField/unrequireField use the same "state when terms are NOT matching" logic but only ever change the required flag — they never affect visibility. If the same target is also hidden by another rule, hidden always wins (a hidden field is never enforced as required), so don\'t add a redundant unrequireField just because a field is also conditionally hidden.\n' +
        'skipToPage only ever skips forward — from the trigger\'s page to a later page — hiding the pages strictly between them. Never propose skipToPage to the current page, an earlier page, or as a substitute for hidePage on the trigger\'s own page. The target page must ALREADY exist ("last page" means the final existing page): never call addPage to create a skip target, and if no valid target exists say so instead.\n' +
        'skipToField is the question-level version: it hides every question strictly between the trigger\'s latest field and the target question (across pages), so it only works forward. Never propose a target that comes before or equals the trigger field.\n' +
        'skipToEnd takes no target: it ends the form after the trigger by hiding every later question and page, so the respondent goes straight to submit/the thank-you screen. Use it for "end the survey / finish here if P" requests.\n' +
        'The between operator (number, rating, slider and date fields) matches an INCLUSIVE range: value is the lower bound and valueTo the upper bound. Use it for "between 18 and 65" instead of two terms.',
      inputSchema: conditionRuleInputSchema.extend({
        rationale: z.string().min(1).describe('Brief explanation for the reviewer'),
      }),
      execute: async ({ combinator, terms, actions, rationale }) => {
        const resolved = resolveConditionRule(workingSchema, { combinator, terms, actions });
        if ('error' in resolved) return resolved;
        return { type: 'PROPOSE_CONDITION_RULE' as const, rule: resolved.rule, rationale };
      },
    }),

    listConditionRules: tool({
      description:
        'List the form\'s EXISTING conditional logic rules: id, on/off, a plain-language summary (field labels, page titles) and any problems (deleted questions or pages, options that no longer exist, loops, questions that can never be shown). ' +
        'Call it before explaining, fixing, disabling, enabling, deleting or changing existing logic, and whenever the user asks why logic does not work.',
      inputSchema: z.object({}),
      execute: async () => {
        const conditions = workingSchema.conditions ?? [];
        const problems = describeConditionProblems(workingSchema);
        const pages = logicPagesOf(workingSchema);
        const disabled = conditions.filter((rule) => !rule.enabled).length;
        const withProblems = conditions.filter((rule) => problems.has(rule.id)).length;
        return {
          summary: `${conditions.length} rule${conditions.length !== 1 ? 's' : ''} (${disabled} off, ${withProblems} with problems)`,
          rules: conditions.map((rule) => {
            const ruleProblems = problems.get(rule.id) ?? [];
            const cleanup = ruleProblems.length > 0 ? cleanupRuleReferences(rule, pages) : null;
            const brokenOnly = cleanup && JSON.stringify(cleanup.rule) !== JSON.stringify(rule);
            return {
              id: rule.id,
              enabled: rule.enabled,
              rule: describeConditionRule(rule, workingSchema),
              problems: ruleProblems,
              ...(brokenOnly && {
                suggestedFix: cleanup.wouldBeEmpty
                  ? 'delete: nothing usable is left once the deleted parts are removed'
                  : 'replace without the deleted parts',
              }),
            };
          }),
        };
      },
    }),

    proposeConditionChange: tool({
      description:
        'PROPOSAL: change ONE existing conditional logic rule (ids from listConditionRules). action "disable" turns it off, "enable" turns it back on, "delete" removes it, "replace" rewrites it in place (keeps its id; pass the complete corrected rule in "rule", same shape and rules as upsertConditionRule). ' +
        'Does NOT apply: the user confirms in a card. Use it to fix problems listConditionRules reports; never add a second rule with upsertConditionRule to patch an existing one.',
      inputSchema: z.object({
        ruleId: z.string().min(1).describe('Rule id from listConditionRules'),
        action: z.enum(['disable', 'enable', 'delete', 'replace']),
        rule: conditionRuleInputSchema.nullable().optional().describe('REPLACE ONLY: the complete corrected rule; omit for other actions'),
        rationale: z.string().min(1).describe('Brief explanation for the reviewer: what is wrong and what this changes'),
      }),
      execute: async ({ ruleId, action, rule, rationale }) => {
        const existing = (workingSchema.conditions ?? []).find((candidate) => candidate.id === ruleId);
        if (!existing) return { error: `Rule ${ruleId} not found. Call listConditionRules for valid rule ids.` };
        const ruleSummary = describeConditionRule(existing, workingSchema);
        if (action === 'disable' && !existing.enabled) return { error: 'That rule is already off. Nothing to change.' };
        if (action === 'enable' && existing.enabled) return { error: 'That rule is already on. Nothing to change.' };
        if (action !== 'replace') {
          return { type: 'PROPOSE_CONDITION_CHANGE' as const, action, ruleId, ruleSummary, rationale };
        }
        if (!rule) return { error: 'action "replace" needs the complete corrected rule in "rule".' };
        const resolved = resolveConditionRule(workingSchema, rule, { id: existing.id, enabled: existing.enabled });
        if ('error' in resolved) return resolved;
        if (JSON.stringify(resolved.rule) === JSON.stringify(existing)) {
          return { error: 'The replacement is identical to the current rule. Nothing to change.' };
        }
        return {
          type: 'PROPOSE_CONDITION_CHANGE' as const,
          action,
          ruleId,
          ruleSummary,
          rule: resolved.rule,
          newRuleSummary: describeConditionRule(resolved.rule, workingSchema),
          rationale,
        };
      },
    }),

    listPlugins: tool({
      description:
        'List this form\'s integrations (plugins) in compact format: id|type|"name"|on/off. Call before updatePlugin/removePlugin.',
      inputSchema: z.object({}),
      execute: async () => {
        if (!formId) return { summary: '0 integrations', plugins: [] };
        const rows = await prisma.formPlugin.findMany({
          where: { formId },
          select: { id: true, type: true, name: true, enabled: true },
          orderBy: { createdAt: 'asc' },
        });
        return {
          summary: `${rows.length} integration${rows.length !== 1 ? 's' : ''}`,
          plugins: rows.map((r) => `${r.id}|${r.type}|"${r.name}"|${r.enabled ? 'on' : 'off'}`),
        };
      },
    }),

    /**
     * AI tool: proposes a new integration (FormPlugin row) for user confirmation.
     * Unlike the content tools, an accepted proposal is applied via the createFormPlugin
     * GraphQL mutation on the frontend — plugins live in Postgres, not the Y.js doc.
     * Never auto-applied; config is validated per plugin type before proposing.
     */
    proposePlugin: tool({
      description:
        'PROPOSAL: create an integration that runs on form submission (webhook | email). Does NOT apply — user must confirm in the card. Provide only the config block matching pluginType. Reference form fields by visible label or id.',
      inputSchema: z.object({
        pluginType: z.enum(AI_PLUGIN_TYPES),
        name: z.string().min(1).max(100).describe('Short display name for the integration'),
        webhook: z.object({
          url: z.string().describe('HTTPS endpoint to POST submissions to'),
        }).optional(),
        email: z.object({
          recipientEmail: z.string().nullable().optional().describe('Static recipient address(es), comma-separated for more than one'),
          recipientField: z.string().nullable().optional().describe('Email field (label or id) whose answer becomes a recipient'),
          subject: z.string().min(1),
          message: z.string().min(1),
          sendToSubmitter: z.boolean().optional(),
        }).optional(),
        rationale: z.string().min(1).describe('Brief explanation for the reviewer'),
      }),
      execute: async ({ pluginType, name, webhook, email, rationale }) => {
        let config: Record<string, unknown>;

        if (pluginType === 'webhook') {
          if (!webhook?.url) return { error: 'The webhook config block with a url is required for pluginType "webhook".' };
          let parsed: URL;
          try { parsed = new URL(webhook.url); } catch { return { error: `"${webhook.url}" is not a valid URL.` }; }
          if (parsed.protocol !== 'https:') return { error: 'Webhook URLs must use https.' };
          try {
            await assertOutboundUrlAllowed(webhook.url);
          } catch (error) {
            if (error instanceof UnsafeUrlError) return { error: `That webhook URL is not allowed: ${error.message}` };
            throw error;
          }
          // Signing secrets are never taken through chat (the model and chat history would see
          // them); the owner sets one in the integration's settings after it is created.
          config = { type: 'webhook', url: webhook.url };
        } else {
          if (!email) return { error: 'The email config block is required for pluginType "email".' };
          // Mirrors EmailPluginConfig: at least one of recipientEmail / recipientFieldId is required.
          if (!email.recipientEmail && !email.recipientField) {
            return { error: 'Email integrations need recipientEmail, recipientField, or both.' };
          }
          if (email.recipientEmail) {
            const { valid, invalid } = validateEmailList(email.recipientEmail);
            if (invalid.length > 0 || valid.length === 0) {
              return { error: `"${email.recipientEmail}" is not a valid email address.` };
            }
          }
          config = { type: 'email', subject: email.subject, message: email.message };
          if (email.recipientEmail) config.recipientEmail = parseEmailList(email.recipientEmail).join(', ');
          if (email.sendToSubmitter !== undefined) config.sendToSubmitter = email.sendToSubmitter;
          if (email.recipientField) {
            const field = resolveField(workingSchema, email.recipientField);
            if (!field) return { error: `I couldn't find a unique field matching "${email.recipientField}". Please use the exact field label.` };
            if (normalizeFieldType(field.type) !== 'email_field') {
              return { error: `"${field.label ?? email.recipientField}" is not an email field, so it cannot supply the recipient address.` };
            }
            config.recipientFieldId = field.id;
            config.recipientFieldLabel = field.label;
          }
        }

        // 'form.submitted' is the only subscribable event today; plugin.test is internal.
        return { type: 'PROPOSE_CREATE_PLUGIN' as const, pluginType, name, config, events: ['form.submitted'], rationale };
      },
    }),

    updatePlugin: tool({
      description:
        'PROPOSAL: rename or enable/disable an existing integration. Does NOT apply — user must confirm. Get pluginId from listPlugins.',
      inputSchema: z.object({
        pluginId: z.string().min(1).describe('The plugin ID from listPlugins'),
        name: z.string().min(1).max(100).nullable().optional().describe('New display name; omit to keep'),
        enabled: z.boolean().nullable().optional().describe('true to enable, false to disable; omit to keep'),
        rationale: z.string().min(1).describe('Brief explanation for the reviewer'),
      }),
      execute: async ({ pluginId, name, enabled, rationale }) => {
        if (name == null && enabled == null) return { error: 'Nothing to change — provide name and/or enabled.' };
        if (!formId) return { error: 'Integrations are unavailable for this form.' };
        const plugin = await prisma.formPlugin.findFirst({ where: { id: pluginId, formId }, select: { id: true, type: true, name: true, enabled: true } });
        if (!plugin) return { error: `Integration ${pluginId} not found — call listPlugins for valid ids.` };
        return {
          type: 'PROPOSE_UPDATE_PLUGIN' as const,
          pluginId,
          pluginType: plugin.type,
          name: plugin.name,
          updates: { ...(name != null && { name }), ...(enabled != null && { enabled }) },
          rationale,
        };
      },
    }),

    removePlugin: tool({
      description:
        'PROPOSAL: delete an existing integration. Does NOT delete — user must confirm. Get pluginId from listPlugins.',
      inputSchema: z.object({
        pluginId: z.string().min(1).describe('The plugin ID from listPlugins'),
        rationale: z.string().min(1).describe('Brief explanation for the reviewer'),
      }),
      execute: async ({ pluginId, rationale }) => {
        if (!formId) return { error: 'Integrations are unavailable for this form.' };
        const plugin = await prisma.formPlugin.findFirst({ where: { id: pluginId, formId }, select: { id: true, type: true, name: true } });
        if (!plugin) return { error: `Integration ${pluginId} not found — call listPlugins for valid ids.` };
        return { type: 'PROPOSE_DELETE_PLUGIN' as const, pluginId, pluginType: plugin.type, name: plugin.name, rationale };
      },
    }),
  };

  const layoutTools = createLayoutTools(workingSchema, { gridLayoutEnabled });

  // Conditional tool inclusion based on tier and form state:
  // - 'minimal': core CRUD only (addField, updateFields, addPage, navigateToPage, updateLayout)
  // - 'core': minimal + updateFieldsBatch, removeFields, renamePage, reorder, removePage
  // - 'full': all tools including proposals and relocation
  const minimalTools = {
    addField: mutationTools.addField,
    updateFields: mutationTools.updateFields,
    addPage: mutationTools.addPage,
    navigateToPage: mutationTools.navigateToPage,
    updateLayout: mutationTools.updateLayout,
  };

  const coreTools = {
    ...minimalTools,
    updateFieldsBatch: mutationTools.updateFieldsBatch,
    removeFields: mutationTools.removeFields,
    renamePage: mutationTools.renamePage,
    reorder: mutationTools.reorder,
    ...(totalPages > 1 ? { removePage: mutationTools.removePage } : {}),
    // Rich text blocks (headings, paragraphs, lists): single edits, so core tier
    ...layoutTools.richTextTools,
  };

  const fullTools = {
    ...coreTools,
    ...(totalPages > 1 || totalFields > 0 ? { removePage: mutationTools.removePage } : {}),
    ...(totalFields > 0 ? { relocateField: mutationTools.relocateField } : {}),
    ...(totalFields > 2 ? { proposeValidation: mutationTools.proposeValidation } : {}),
    ...(totalFields > 0 ? { proposeFieldTypeChange: mutationTools.proposeFieldTypeChange } : {}),
    ...(totalFields > 0 ? { upsertConditionRule: mutationTools.upsertConditionRule } : {}),
    // Existing logic: read + change proposals (disable/enable/delete/replace), full tier only
    ...(totalFields > 0 ? { listConditionRules: mutationTools.listConditionRules } : {}),
    ...(totalConditionRules > 0 ? { proposeConditionChange: mutationTools.proposeConditionChange } : {}),
    // Plugin tools are full-tier only AND OWNER-gated: automation has external side effects,
    // so it never rides the cheap default path, and only owners (who pass createFormPlugin's own
    // OWNER check) get working plugin tools. Everyone else gets a proposePlugin that always refuses:
    // without it the model, asked for "email me when…", reached for the closest tool it had and
    // proposed a show/hide rule instead. The refusal gives it a truthful result to report.
    ...(canManagePlugins ? {
      listPlugins: mutationTools.listPlugins,
      proposePlugin: mutationTools.proposePlugin,
      updatePlugin: mutationTools.updatePlugin,
      removePlugin: mutationTools.removePlugin,
    } : {
      proposePlugin: tool({
        description: mutationTools.proposePlugin.description,
        inputSchema: mutationTools.proposePlugin.inputSchema,
        execute: async () => ({
          error:
            'Only the form owner can add integrations (email notifications, webhooks). Nothing was created. Tell the user the form owner can add it under Integrations; do not propose any other change instead.',
        }),
      }),
    }),
    // Automations (aiAutomationTools.ts): same OWNER gate as plugins — every action the AI can
    // describe delivers data off-platform, which only an OWNER may publish. Non-owners get a
    // proposeAutomation that refuses, for the same reason as proposePlugin above.
    ...(canManagePlugins
      ? createAutomationTools(workingSchema, { formId, resolveField, currentUserEmail: opts?.currentUserEmail })
      : { proposeAutomation: createRefusingAutomationTool() }),
    // Brand kits + form settings: full tier only (routed there by intentClassifier).
    // proposeSettingsChange refuses for callers without edit access, like proposePlugin above.
    ...brandSettings.tools,
  };

  // Grid layouts (columns side by side) are multi-step: full tier only
  const fullWithGridTools = { ...fullTools, ...layoutTools.gridTools };

  const tieredTools = toolTier === 'minimal' ? minimalTools : toolTier === 'core' ? coreTools : fullWithGridTools;

  return {
    ...(includeReadTools ? readTools : {}),
    ...tieredTools,
  };
}

export type FormOperation =
  | { type: 'ADD_FIELD'; pageId: string; insertAfterFieldId: string | null; fieldType: string; label: string; required: boolean; placeholder: string | null; options: string[] | null; correctAnswers?: string[] | null; ratingStyle?: 'stars' | 'scale' | null; ratingMin?: 0 | 1 | null; ratingMax?: number | null; lowLabel?: string | null; highLabel?: string | null; sliderMin?: number | null; sliderMax?: number | null; sliderStep?: number | null; multiple?: boolean | null; paramName?: string | null }
  | { type: 'UPDATE_FIELDS'; fieldIds: string[]; updates: Record<string, unknown> }
  | { type: 'UPDATE_FIELDS_BATCH'; items: Array<{ fieldId: string; updates: Record<string, unknown> }> }
  | { type: 'RELOCATE_FIELD'; fieldId: string; targetPageId: string; insertAfterFieldId: string | null; mode: 'move' | 'copy' }
  | { type: 'REORDER'; scope: 'fields' | 'pages'; ids: string[]; pageId?: string }
  | { type: 'UPDATE_LAYOUT'; content?: string; customCTAButtonName?: string; tokens?: Record<string, string>; pageMode?: 'multipage' | 'cards'; cards?: CardOptions }
  | { type: 'RENAME_PAGE'; pageId: string; newTitle: string }
  | { type: 'ADD_PAGE'; pageId: string; title: string; insertAfterPageId: string | null }
  | { type: 'NAVIGATE_TO_PAGE'; pageId: string }
  | { type: 'PROPOSE_VALIDATION'; suggestions: Array<{ fieldId: string; fieldLabel: string; fieldType: string; validation?: { minLength?: number | null; maxLength?: number | null; minSelections?: number | null; maxSelections?: number | null }; min?: number | null; max?: number | null; required?: boolean }>; rationale: string }
  | { type: 'PROPOSE_DELETE_FIELDS'; fields: Array<{ fieldId: string; label: string; responseCount: number; kind?: 'grid' | 'richtext'; columns?: number }> }
  | { type: 'PROPOSE_DELETE_PAGE'; pageId: string; pageTitle: string; fieldCount: number; responseCount: number }
  | { type: 'PROPOSE_FIELD_TYPE_CHANGE'; fieldId: string; label: string; currentType: string; newFieldType: string; responseCount: number }
  | { type: 'PROPOSE_CONDITION_RULE'; rule: ConditionalRule; rationale: string }
  | { type: 'PROPOSE_CONDITION_CHANGE'; action: 'disable' | 'enable' | 'delete' | 'replace'; ruleId: string; ruleSummary: string; rule?: ConditionalRule; newRuleSummary?: string; rationale: string }
  | { type: 'PROPOSE_CREATE_PLUGIN'; pluginType: 'webhook' | 'email'; name: string; config: Record<string, unknown>; events: string[]; rationale: string }
  | { type: 'PROPOSE_UPDATE_PLUGIN'; pluginId: string; pluginType: string; name: string; updates: { name?: string; enabled?: boolean }; rationale: string }
  | { type: 'PROPOSE_DELETE_PLUGIN'; pluginId: string; pluginType: string; name: string; rationale: string }
  | AutomationProposal
  | { type: 'ADD_RICH_TEXT'; pageId: string; insertAfterFieldId: string | null; content: string; gridId?: string; gridColumn?: number }
  | { type: 'UPDATE_RICH_TEXT'; pageId: string; fieldId: string; content: string }
  | { type: 'CREATE_GRID'; pageId: string; gridId: string; insertAfterFieldId: string | null; columnWidths: number[] }
  | { type: 'PLACE_IN_GRID'; pageId: string; gridId: string; assignments: Array<{ fieldId: string; gridColumn: number }> }
  | { type: 'REMOVE_FROM_GRID'; items: Array<{ pageId: string; fieldId: string; kind: 'field' | 'grid' }> }
  | BrandSettingsOperation;
