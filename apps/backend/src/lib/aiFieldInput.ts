/**
 * The one compact field shape the AI writes, for new fields (addFields) and edits (updateFields).
 *
 * Tool schemas are sent to the model on every step, so the shape stays small: `min`/`max` mean the
 * limit that fits the field's type (number range, text length, earliest/latest date or time, slider
 * or rating range, checkbox picks) instead of one pair of properties per type. This module checks
 * the values and translates them to the operation the builder applies and to the stored field.
 */
import { z } from 'zod';
import {
  ADDRESS_PARTS,
  DEFAULT_MATRIX_COLUMN_LABELS,
  DEFAULT_MATRIX_ROW_LABELS,
  SLIDER_BOUND_LIMIT,
  isReservedPrefillParam,
  normalizeTimeValue,
  relabelMatrixItems,
  type MatrixItem,
} from '@dculus/types';

// Field type tokens the AI uses.
export const FIELD_TYPE_TOKENS = ['text', 'textarea', 'email', 'number', 'date', 'select', 'radio', 'checkbox', 'file', 'phone', 'rating', 'hidden', 'url', 'time', 'yesNo', 'slider', 'imageChoice', 'signature', 'matrix', 'address', 'ranking'] as const;
export type FieldTypeToken = (typeof FIELD_TYPE_TOKENS)[number];

export const TOKEN_TO_STORED_TYPE: Record<FieldTypeToken, string> = {
  text: 'text_input_field',
  textarea: 'text_area_field',
  email: 'email_field',
  number: 'number_field',
  date: 'date_field',
  select: 'select_field',
  radio: 'radio_field',
  checkbox: 'checkbox_field',
  file: 'file_upload_field',
  phone: 'phone_number_field',
  rating: 'rating_field',
  hidden: 'hidden_field',
  url: 'url_field',
  time: 'time_field',
  yesNo: 'yes_no_field',
  slider: 'slider_field',
  imageChoice: 'image_choice_field',
  signature: 'signature_field',
  matrix: 'matrix_field',
  address: 'address_field',
  ranking: 'ranking_field',
};

const STORED_TYPE_TO_TOKEN = new Map(
  Object.entries(TOKEN_TO_STORED_TYPE).map(([token, stored]) => [stored, token as FieldTypeToken])
);

/** 'text_input_field' / 'TEXT_INPUT_FIELD' → 'text'; unknown types pass through. */
export const typeTokenOf = (storedType: unknown): string =>
  STORED_TYPE_TO_TOKEN.get(String(storedType ?? '').toLowerCase()) ?? String(storedType ?? '');

const OPTION_TYPES = new Set<string>(['select', 'radio', 'checkbox', 'imageChoice', 'ranking']);
const KEYED_TYPES = new Set<string>(['radio', 'checkbox', 'select', 'imageChoice']);

const limit = z.union([z.number(), z.string()]).nullable().optional();
const text = (max: number) => z.string().max(max).nullable().optional();

/** Everything but the type and the label. null clears placeholder, hint and limits; other nulls mean "unchanged". */
export const fieldSettingsShape = {
  required: z.boolean().nullable().optional(),
  placeholder: z.string().nullable().optional(),
  hint: z.string().nullable().optional(),
  options: z.array(z.string()).nullable().optional().describe('select, radio, checkbox, imageChoice, ranking'),
  correctAnswers: z.array(z.string()).nullable().optional().describe('Quiz answer key: exact option texts'),
  min: limit.describe('Lower limit that fits the type: number, text length, date YYYY-MM-DD, time HH:mm, slider, rating 0-1, checkbox picks'),
  max: limit.describe('Upper limit, same rule; rating 3-10'),
  step: z.number().positive().nullable().optional().describe('slider'),
  ratingStyle: z.enum(['stars', 'scale']).nullable().optional().describe('NPS = scale, min 0, max 10'),
  lowLabel: text(60),
  highLabel: text(60),
  multiple: z.boolean().nullable().optional().describe('imageChoice'),
  rows: z.array(z.string().max(120)).min(1).max(20).nullable().optional().describe('matrix'),
  columns: z.array(z.string().max(120)).min(2).max(10).nullable().optional().describe('matrix'),
  yesLabel: text(40),
  noLabel: text(40),
  shownParts: z.array(z.enum(ADDRESS_PARTS)).min(1).nullable().optional().describe('address'),
  requiredParts: z.array(z.enum(ADDRESS_PARTS)).nullable().optional(),
  defaultCountry: text(100),
  paramName: z.string().nullable().optional().describe('hidden: URL parameter that fills it'),
};

export type FieldSettings = z.infer<z.ZodObject<typeof fieldSettingsShape>>;

type Failure = { error: string };
const fail = (error: string): Failure => ({ error });

/** A slider needs max above min; the builder would otherwise quietly reset an invalid pair to 0-100. */
const sliderRangeError = (min: number, max: number): Failure | null =>
  Math.abs(min) > SLIDER_BOUND_LIMIT || Math.abs(max) > SLIDER_BOUND_LIMIT
    ? fail(`Slider limits must be between -${SLIDER_BOUND_LIMIT} and ${SLIDER_BOUND_LIMIT} (got ${min} to ${max}).`)
    : max > min
      ? null
      : fail(`The slider's max (${max}) must be greater than its min (${min}).`);

/** Types with a min or max; the others only accept clearing them. */
const LIMITED_TYPES = new Set(['date', 'time', 'slider', 'rating', 'number', 'text', 'textarea', 'checkbox']);

type Limit = number | string | null | undefined;

const numericLimit = (value: Limit): number | null | undefined => {
  if (value === null || value === undefined) return value;
  const parsed = typeof value === 'number' ? value : value.trim() === '' ? NaN : Number(value);
  return Number.isFinite(parsed) ? parsed : NaN;
};

const isRealDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

/**
 * `min`/`max` for one field type, as the keys the builder's fields use. `current` is the stored
 * field being edited, so a lone bound is checked against the bound that stays.
 */
function translateLimits(type: string, min: Limit, max: Limit, current: any): { keys: Record<string, unknown> } | Failure {
  if (min === undefined && max === undefined) return { keys: {} };
  // Clearing a limit is fine on a type that never has one
  if (min == null && max == null && !LIMITED_TYPES.has(type)) return { keys: {} };
  const pair = (lowKey: string, highKey: string, low: unknown, high: unknown) => ({
    keys: { ...(low !== undefined && { [lowKey]: low }), ...(high !== undefined && { [highKey]: high }) },
  });

  if (type === 'date' || type === 'time') {
    const [lowKey, highKey] = type === 'date' ? ['minDate', 'maxDate'] : ['minTime', 'maxTime'];
    const read = (value: Limit): string | null | undefined | Failure => {
      if (value === null || value === undefined) return value;
      const raw = String(value).trim();
      if (type === 'date') return isRealDate(raw) ? raw : fail(`"${raw}" must be a date in YYYY-MM-DD format.`);
      return normalizeTimeValue(raw) ?? fail(`"${raw}" must be a 24-hour time like 14:30.`);
    };
    const low = read(min);
    const high = read(max);
    if (low && typeof low === 'object') return low;
    if (high && typeof high === 'object') return high;
    // A time window may cross midnight, so only dates are ordered
    const from = low === undefined ? current?.[lowKey] : low;
    const to = high === undefined ? current?.[highKey] : high;
    if (type === 'date' && from && to && from > to) return fail(`The latest date (${to}) is before the earliest date (${from}).`);
    return pair(lowKey, highKey, low, high);
  }

  const low = numericLimit(min);
  const high = numericLimit(max);
  if (Number.isNaN(low) || Number.isNaN(high)) return fail(`min and max must be numbers for a ${type} field.`);

  if (type === 'slider') {
    // A null slider bound means "leave it", so the range checked is the range applied
    const rangeError = sliderRangeError(low ?? current?.minValue ?? 0, high ?? current?.maxValue ?? 100);
    if (rangeError) return rangeError;
    return pair('sliderMin', 'sliderMax', low ?? undefined, high ?? undefined);
  }
  if (type === 'rating') {
    if (typeof low === 'number' && low !== 0 && low !== 1) return fail('A rating starts at 0 or 1.');
    if (typeof high === 'number' && !(Number.isInteger(high) && high >= 3 && high <= 10)) return fail('A rating goes up to a whole number from 3 to 10.');
    return pair('minValue', 'maxValue', low ?? undefined, high ?? undefined);
  }
  if (type === 'number') {
    const from = low === undefined ? current?.min : low;
    const to = high === undefined ? current?.max : high;
    if (typeof from === 'number' && typeof to === 'number' && from > to) return fail(`min (${from}) is above max (${to}).`);
    return pair('min', 'max', low, high);
  }
  const lengthKeys: Record<string, [string, string]> = {
    text: ['minLength', 'maxLength'],
    textarea: ['minLength', 'maxLength'],
    checkbox: ['minSelections', 'maxSelections'],
  };
  const names = lengthKeys[type];
  if (!names) return fail(`A ${type} field has no min or max.`);
  for (const value of [low, high]) {
    if (typeof value === 'number' && !(Number.isInteger(value) && value >= 0)) return fail(`min and max must be whole numbers for a ${type} field.`);
  }
  const from = low === undefined ? current?.validation?.[names[0]] : low;
  const to = high === undefined ? current?.validation?.[names[1]] : high;
  if (typeof from === 'number' && typeof to === 'number' && from > to) return fail(`min (${from}) is above max (${to}).`);
  return { keys: { validation: pair(names[0], names[1], low, high).keys } };
}

function paramNameError(name: string): Failure | null {
  if (!/^[A-Za-z0-9_.-]{0,64}$/.test(name)) return fail(`"${name}" is not a valid URL parameter name. Use letters, numbers, _ . or -.`);
  return isReservedPrefillParam(name) ? fail(`"${name}" is reserved by the embed frame. Choose another parameter name.`) : null;
}

/** Fisher–Yates shuffle into a new array — used to scramble quiz option order. */
const shuffledCopy = <T>(items: readonly T[]): T[] => {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

const cleanOptions = (options: readonly string[]): string[] =>
  Array.from(new Set(options.map((option) => option.trim()).filter(Boolean)));

/** The keyed options, exact text only; a single-pick question has exactly one. */
function answerKey(type: string, wanted: readonly string[], options: readonly string[], multiple: boolean): string[] | Failure {
  if (!KEYED_TYPES.has(type)) return fail(`A ${type} field cannot have correctAnswers. Use radio (one answer) or checkbox (several).`);
  const missing = wanted.filter((answer) => !options.includes(answer));
  if (missing.length > 0) return fail(`correctAnswers must repeat option text exactly. Not an option: ${missing.join(', ')}.`);
  const single = type === 'radio' || type === 'select' || (type === 'imageChoice' && !multiple);
  return single ? wanted.slice(0, 1) : [...wanted];
}

/** What an ADD_FIELD operation says about the field itself (its page and position are added by the tool). */
export interface NewFieldOp {
  fieldType: FieldTypeToken;
  label: string;
  required: boolean;
  placeholder: string | null;
  hint?: string;
  options: string[] | null;
  correctAnswers?: string[];
  min?: number;
  max?: number;
  minDate?: string;
  maxDate?: string;
  minTime?: string;
  maxTime?: string;
  validation?: { minLength?: number; maxLength?: number; minSelections?: number; maxSelections?: number };
  ratingStyle?: 'stars' | 'scale';
  ratingMin?: number;
  ratingMax?: number;
  lowLabel?: string;
  highLabel?: string;
  sliderMin?: number;
  sliderMax?: number;
  sliderStep?: number;
  multiple?: boolean;
  rows?: MatrixItem[];
  columns?: MatrixItem[];
  yesLabel?: string;
  noLabel?: string;
  shownParts?: string[];
  requiredParts?: string[];
  defaultCountry?: string;
  paramName?: string;
}

/** Checks one new field; returns the operation body and the field as later calls in the turn see it. */
export function buildNewField(
  input: FieldSettings & { type: FieldTypeToken; label: string }
): { op: NewFieldOp; stored: Record<string, unknown> } | Failure {
  const { type } = input;
  const label = input.label.trim();
  if (!label) return fail('Every field needs a label.');

  let options: string[] | null = null;
  if (OPTION_TYPES.has(type)) {
    options = cleanOptions(input.options ?? []);
    if (options.length < 2) return fail(`"${label}" is a ${type} field, so it needs at least 2 options.`);
  }
  let correctAnswers: string[] | undefined;
  if (input.correctAnswers?.length) {
    const key = answerKey(type, input.correctAnswers.map((answer) => answer.trim()), options ?? [], input.multiple === true);
    if ('error' in key) return fail(`"${label}": ${key.error}`);
    correctAnswers = key;
    // Reshuffled so the keyed answer isn't predictably first
    options = shuffledCopy(options!);
  }

  // Stars always start at 1; a scale defaults to 1-5 like the builder
  const isStars = type === 'rating' && (input.ratingStyle ?? (input.min === 0 || input.min === '0' ? 'scale' : 'stars')) === 'stars';
  const limits = translateLimits(type, isStars ? undefined : (input.min ?? undefined), input.max ?? undefined, undefined);
  if ('error' in limits) return fail(`"${label}": ${limits.error}`);
  const { minValue, maxValue, ...limitKeys } = limits.keys as Record<string, any>;

  if (type === 'hidden' && input.paramName) {
    const problem = paramNameError(input.paramName);
    if (problem) return problem;
  }

  const rows = type === 'matrix' ? relabelMatrixItems([], input.rows?.length ? input.rows : DEFAULT_MATRIX_ROW_LABELS, 'r') : undefined;
  const columns = type === 'matrix' ? relabelMatrixItems([], input.columns?.length ? input.columns : DEFAULT_MATRIX_COLUMN_LABELS, 'c') : undefined;
  const scaleLabels = type === 'rating' || type === 'slider';

  const op: NewFieldOp = {
    fieldType: type,
    label,
    required: type !== 'hidden' && input.required === true,
    placeholder: input.placeholder ?? null,
    options,
    ...(input.hint && { hint: input.hint }),
    ...(correctAnswers && { correctAnswers }),
    ...limitKeys,
    ...(type === 'rating' && {
      ratingStyle: isStars ? 'stars' : 'scale',
      ratingMin: minValue ?? 1,
      ratingMax: maxValue ?? 5,
    }),
    ...(type === 'slider' && input.step && { sliderStep: input.step }),
    ...(scaleLabels && input.lowLabel && { lowLabel: input.lowLabel }),
    ...(scaleLabels && input.highLabel && { highLabel: input.highLabel }),
    ...(type === 'imageChoice' && { multiple: input.multiple === true }),
    ...(type === 'matrix' && { rows, columns }),
    ...(type === 'yesNo' && input.yesLabel && { yesLabel: input.yesLabel }),
    ...(type === 'yesNo' && input.noLabel && { noLabel: input.noLabel }),
    ...(type === 'address' && input.shownParts?.length && { shownParts: input.shownParts }),
    ...(type === 'address' && input.requiredParts && { requiredParts: input.requiredParts }),
    ...(type === 'address' && input.defaultCountry && { defaultCountry: input.defaultCountry }),
    ...(type === 'hidden' && input.paramName && { paramName: input.paramName }),
  };

  const stored: Record<string, unknown> = {
    type: TOKEN_TO_STORED_TYPE[type],
    label,
    required: op.required,
    placeholder: op.placeholder,
    hint: op.hint ?? null,
    options,
    ...(op.validation && { validation: op.validation }),
    ...(op.min !== undefined && { min: op.min }),
    ...(op.max !== undefined && { max: op.max }),
    ...(op.minDate && { minDate: op.minDate }),
    ...(op.maxDate && { maxDate: op.maxDate }),
    ...(op.minTime && { minTime: op.minTime }),
    ...(op.maxTime && { maxTime: op.maxTime }),
    ...(type === 'rating' && { ratingStyle: op.ratingStyle, minValue: op.ratingMin, maxValue: op.ratingMax }),
    ...(type === 'slider' && { minValue: op.sliderMin ?? 0, maxValue: op.sliderMax ?? 100 }),
    ...(type === 'imageChoice' && { multiple: op.multiple }),
    ...(type === 'matrix' && { rows, columns }),
    ...(op.yesLabel && { yesLabel: op.yesLabel }),
    ...(op.noLabel && { noLabel: op.noLabel }),
  };
  return { op, stored };
}

// null on these clears the text; every null not listed here or below is dropped ("unchanged").
const CLEARED_BY_NULL = new Set(['placeholder', 'hint']);
// null has a meaning downstream (clear the label, step, parts…) and is passed through.
const NULL_PASSES_THROUGH = new Set(['lowLabel', 'highLabel', 'yesLabel', 'noLabel', 'step', 'shownParts', 'requiredParts', 'defaultCountry', 'paramName']);

/**
 * One edit for one existing field: the UPDATE_FIELDS keys the builder applies, plus `commit`,
 * which records the change on `field` so later calls in the same turn see it. No keys means the
 * edit has no effect on this field, for example `required` on a hidden one.
 */
export function buildFieldUpdate(
  field: any,
  input: FieldSettings & { label?: string | null }
): { updates: Record<string, unknown>; commit: () => void } | Failure {
  const type = typeTokenOf(field.type);
  const { min, max, correctAnswers, ...rest } = input;
  const updates: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rest)) {
    if (value === undefined) continue;
    if (value === null) {
      if (CLEARED_BY_NULL.has(key)) updates[key] = '';
      else if (NULL_PASSES_THROUGH.has(key)) updates[key] = null;
      continue;
    }
    // An empty label would blank the question; treat it like "leave unchanged"
    if (key === 'label' && String(value).trim() === '') continue;
    updates[key] = value;
  }
  if (Array.isArray(updates.options)) {
    if (!OPTION_TYPES.has(type)) return fail(`"${field.label}" is a ${type} field and has no options. Use proposeFieldTypeChange to turn it into a choice question.`);
    updates.options = cleanOptions(updates.options as string[]);
    if ((updates.options as string[]).length < 2) return fail(`"${field.label}" needs at least 2 options.`);
  }
  if (type === 'hidden') {
    delete updates.required;
    if (typeof updates.paramName === 'string') {
      const problem = paramNameError(updates.paramName);
      if (problem) return problem;
    }
  }
  if (updates.rows || updates.columns) {
    if (type !== 'matrix') return fail(`"${field.label}" is a ${type} field; only a matrix has rows and columns.`);
    if (updates.rows) updates.rows = relabelMatrixItems(field.rows, updates.rows, 'r');
    if (updates.columns) updates.columns = relabelMatrixItems(field.columns, updates.columns, 'c');
  }
  const limits = translateLimits(type, min, max, field);
  if ('error' in limits) return fail(`"${field.label}": ${limits.error}`);
  Object.assign(updates, limits.keys);
  if (correctAnswers?.length) {
    const options = (updates.options as string[] | undefined) ?? field.options ?? [];
    const key = answerKey(type, correctAnswers.map((answer) => answer.trim()), options, (updates.multiple ?? field.multiple) === true);
    if ('error' in key) return fail(`"${field.label}": ${key.error}`);
    updates.correctAnswers = key;
  }
  return {
    updates,
    commit: () => {
      const { sliderMin, sliderMax, validation, ...plain } = updates as Record<string, any>;
      delete plain.correctAnswers;
      Object.assign(field, plain);
      if (sliderMin !== undefined) field.minValue = sliderMin;
      if (sliderMax !== undefined) field.maxValue = sliderMax;
      if (validation) field.validation = { ...(field.validation ?? {}), ...validation };
    },
  };
}
