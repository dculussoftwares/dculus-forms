/**
 * Pure helpers for the Insights board's session state: cross-filters, date range and compare.
 * The state lives in the URL (`f`, `range`, `from`, `to`, `compare`), never in the saved layout.
 *
 *   ?f=<fieldId>:<value>&f=...   one param per selected option (same field = OR, different = AND)
 *   ?range=7d|30d|90d|custom     omitted = all time
 *   ?from=YYYY-MM-DD&to=YYYY-MM-DD  (custom only, local dates)
 *   ?compare=1                   compare with the previous period of equal length
 */

export type RangePreset = '7d' | '30d' | '90d' | 'custom' | 'all';

export interface FilterSelection {
  fieldId: string;
  value: string;
}

export interface RangeSelection {
  preset: RangePreset;
  /** Local YYYY-MM-DD, only for `custom`. */
  from?: string;
  to?: string;
}

export interface DateWindow {
  /** ISO timestamps, both ends inclusive. */
  start: string;
  end: string;
}

export interface ScopeState {
  filters: FilterSelection[];
  range: RangeSelection;
  compare: boolean;
}

export const FILTER_PARAM = 'f';
export const RANGE_PARAM = 'range';
export const FROM_PARAM = 'from';
export const TO_PARAM = 'to';
export const COMPARE_PARAM = 'compare';
/** Keeps shared URLs and the request size sane; the backend caps at 20 filters. */
export const MAX_FILTER_SELECTIONS = 20;

/** Field types whose answers fall into discrete buckets that can be clicked. */
export const FILTERABLE_FIELD_TYPES: ReadonlySet<string> = new Set([
  'radio_field',
  'select_field',
  'checkbox_field',
  'yes_no_field',
  'rating_field',
]);

export const isFilterableFieldType = (type: string): boolean => FILTERABLE_FIELD_TYPES.has(type);

/** Answer shown for options that were later removed from the form; it is not a real answer to filter on. */
export const REMOVED_OPTIONS_LABEL = 'Other (removed options)';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const parseLocalDate = (value: string | null | undefined): Date | null => {
  if (!value || !DATE_RE.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null;
};

export const toLocalDateString = (date: Date): string => {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${mm}-${dd}`;
};

const startOfDay = (date: Date): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
const endOfDay = (date: Date): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
const addDays = (date: Date, days: number): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

export const parseScope = (params: URLSearchParams): ScopeState => {
  const seen = new Set<string>();
  const filters: FilterSelection[] = [];
  for (const raw of params.getAll(FILTER_PARAM)) {
    const at = raw.indexOf(':');
    if (at <= 0 || at === raw.length - 1) continue;
    const fieldId = raw.slice(0, at);
    const value = raw.slice(at + 1);
    const key = `${fieldId}\u0000${value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    filters.push({ fieldId, value });
    if (filters.length >= MAX_FILTER_SELECTIONS) break;
  }

  const rawRange = params.get(RANGE_PARAM);
  let range: RangeSelection = { preset: 'all' };
  if (rawRange === '7d' || rawRange === '30d' || rawRange === '90d') {
    range = { preset: rawRange };
  } else if (rawRange === 'custom') {
    const from = parseLocalDate(params.get(FROM_PARAM));
    const to = parseLocalDate(params.get(TO_PARAM));
    // An unusable custom range falls back to all time rather than breaking the board
    if (from && to && from <= to) range = { preset: 'custom', from: toLocalDateString(from), to: toLocalDateString(to) };
  }

  return { filters, range, compare: params.get(COMPARE_PARAM) === '1' && range.preset !== 'all' };
};

/** Writes the scope into a copy of `params`, leaving every unrelated param (tab, field...) alone. */
export const writeScope = (params: URLSearchParams, scope: ScopeState): URLSearchParams => {
  const next = new URLSearchParams(params);
  [FILTER_PARAM, RANGE_PARAM, FROM_PARAM, TO_PARAM, COMPARE_PARAM].forEach((key) => next.delete(key));
  scope.filters.forEach((f) => next.append(FILTER_PARAM, `${f.fieldId}:${f.value}`));
  if (scope.range.preset !== 'all') {
    next.set(RANGE_PARAM, scope.range.preset);
    if (scope.range.preset === 'custom' && scope.range.from && scope.range.to) {
      next.set(FROM_PARAM, scope.range.from);
      next.set(TO_PARAM, scope.range.to);
    }
    if (scope.compare) next.set(COMPARE_PARAM, '1');
  }
  return next;
};

const PRESET_DAYS: Record<'7d' | '30d' | '90d', number> = { '7d': 7, '30d': 30, '90d': 90 };

/** The window a range selects, in whole local days ending today (presets) or on the chosen dates. Null = all time. */
export const rangeToWindow = (range: RangeSelection, now: Date = new Date()): DateWindow | null => {
  if (range.preset === 'all') return null;
  if (range.preset === 'custom') {
    const from = parseLocalDate(range.from);
    const to = parseLocalDate(range.to);
    return from && to ? { start: startOfDay(from).toISOString(), end: endOfDay(to).toISOString() } : null;
  }
  const days = PRESET_DAYS[range.preset];
  return {
    start: startOfDay(addDays(now, -(days - 1))).toISOString(),
    end: endOfDay(now).toISOString(),
  };
};

/** The window of equal length (whole days) that ends right before `window` starts. */
export const previousWindow = (window: DateWindow): DateWindow => {
  const start = new Date(window.start);
  const end = new Date(window.end);
  const days = Math.max(1, Math.round((endOfDay(end).getTime() - startOfDay(start).getTime()) / 86_400_000));
  const prevEnd = endOfDay(addDays(startOfDay(start), -1));
  const prevStart = startOfDay(addDays(startOfDay(start), -days));
  return { start: prevStart.toISOString(), end: prevEnd.toISOString() };
};

export interface GraphqlFilter {
  fieldId: string;
  operator: 'IN';
  values: string[];
}

/** One IN filter per field: several chosen values of a question are OR-ed, questions are AND-ed by the server. */
export const toGraphqlFilters = (filters: FilterSelection[]): GraphqlFilter[] => {
  const byField = new Map<string, string[]>();
  filters.forEach((f) => byField.set(f.fieldId, [...(byField.get(f.fieldId) ?? []), f.value]));
  return Array.from(byField, ([fieldId, values]) => ({ fieldId, operator: 'IN' as const, values }));
};

export const isSelected = (filters: FilterSelection[], fieldId: string, value: string): boolean =>
  filters.some((f) => f.fieldId === fieldId && f.value === value);

/** Click toggles: adds the option, or removes it when it is already selected. */
export const toggleSelection = (filters: FilterSelection[], fieldId: string, value: string): FilterSelection[] =>
  isSelected(filters, fieldId, value)
    ? filters.filter((f) => !(f.fieldId === fieldId && f.value === value))
    : filters.length >= MAX_FILTER_SELECTIONS
      ? filters
      : [...filters, { fieldId, value }];

/** Percentage change, or null when there is no meaningful base to compare with. */
export type Delta =
  | { kind: 'none' }
  | { kind: 'new' }
  | { kind: 'flat' }
  | { kind: 'up' | 'down'; percent: number };

export const computeDelta = (current: number, previous: number): Delta => {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return { kind: 'none' };
  if (previous === 0) return current === 0 ? { kind: 'none' } : { kind: 'new' };
  const percent = Math.round(((current - previous) / previous) * 100);
  if (percent === 0) return { kind: 'flat' };
  return { kind: percent > 0 ? 'up' : 'down', percent: Math.abs(percent) };
};
