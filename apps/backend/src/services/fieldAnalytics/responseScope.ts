/**
 * Response scope for analytics: the optional cross-filters and submission date range that narrow
 * which responses the field analytics are computed over. Reuses the Responses-page filter engine
 * (applyResponseFilters) so a filter means exactly the same thing in both places.
 *
 * Combination rules:
 *  - Filters on different fields are ANDed (a response must satisfy every active field).
 *  - Several values for one field are expressed as one IN filter (OR within the field).
 *  - A field's own filters are ignored when computing that field's analytics ("self-exclusion"),
 *    so the question being filtered keeps showing every option and stays clickable.
 *  - The date range is a hard AND gate (submittedAt, both ends inclusive) applied before filters.
 */

import { responseRepository } from '../../repositories/index.js';
import { isAiGeneratedResponse } from '../fakeResponseService.js';
import { attachFilterContext } from '../responseFilterContext.js';
import { applyResponseFilters, type ResponseFilter } from '../responseFilterService.js';

export const MAX_ANALYTICS_FILTERS = 20;
const MAX_FIELD_ID_LENGTH = 128;

export interface AnalyticsDateRange {
  from?: string | null;
  to?: string | null;
}

export interface AnalyticsScope {
  filters?: ResponseFilter[] | null;
  dateRange?: AnalyticsDateRange | null;
}

export type ScopeCheck = { ok: true } | { ok: false; message: string };

const parseBound = (value: string | null | undefined): number | null => {
  if (value === undefined || value === null || value === '') return null;
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? Number.NaN : ms;
};

/** Cheap structural validation, run by resolvers before any response is loaded. */
export const validateScope = (scope: AnalyticsScope | undefined | null): ScopeCheck => {
  if (!scope) return { ok: true };
  const filters = scope.filters ?? [];
  if (filters.length > MAX_ANALYTICS_FILTERS) {
    return { ok: false, message: `At most ${MAX_ANALYTICS_FILTERS} filters are allowed` };
  }
  for (const filter of filters) {
    if (typeof filter.fieldId !== 'string' || !filter.fieldId || filter.fieldId.length > MAX_FIELD_ID_LENGTH) {
      return { ok: false, message: 'Invalid filter field' };
    }
  }
  const from = parseBound(scope.dateRange?.from);
  const to = parseBound(scope.dateRange?.to);
  if (Number.isNaN(from) || Number.isNaN(to)) return { ok: false, message: 'Invalid date range' };
  if (from !== null && to !== null && from > to) {
    return { ok: false, message: 'Date range start must not be after its end' };
  }
  return { ok: true };
};

export const hasActiveScope = (scope: AnalyticsScope | undefined | null): boolean =>
  !!scope &&
  ((scope.filters?.length ?? 0) > 0 ||
    parseBound(scope.dateRange?.from) !== null ||
    parseBound(scope.dateRange?.to) !== null);

interface RowLike {
  id: string;
  data: unknown;
  submittedAt: Date;
  metadata?: unknown;
}

const withinRange = (row: RowLike, from: number | null, to: number | null): boolean => {
  const ts = new Date(row.submittedAt).getTime();
  return (from === null || ts >= from) && (to === null || ts <= to);
};

export interface ScopedRows<T extends RowLike> {
  /** Every (non AI-generated) response, before any scope. */
  overall: number;
  /** Responses inside the date range, before filters. */
  dated: T[];
  filters: ResponseFilter[];
}

/** Loads the form's real responses and applies the date range; filters are applied per field by `rowsForField`. */
export const loadScopedRows = async (formId: string, scope?: AnalyticsScope | null) => {
  const all = (await responseRepository.listByForm(formId)).filter(
    (response) => !isAiGeneratedResponse(response.metadata)
  );
  const from = parseBound(scope?.dateRange?.from);
  const to = parseBound(scope?.dateRange?.to);
  const dated = from === null && to === null ? all : all.filter((row) => withinRange(row, from, to));
  const filters = scope?.filters ?? [];
  if (filters.length > 0) await attachFilterContext(dated, formId, filters);
  return { overall: all.length, dated, filters } as ScopedRows<(typeof all)[number]>;
};

/** Rows matching every filter except those on `fieldId` (omit it for the overall population). */
export const rowsForField = <T extends RowLike>(scoped: ScopedRows<T>, fieldId?: string): T[] => {
  const filters = fieldId ? scoped.filters.filter((f) => f.fieldId !== fieldId) : scoped.filters;
  return filters.length === 0 ? scoped.dated : (applyResponseFilters(scoped.dated, filters, 'AND') as T[]);
};

export const toAnalyticsResponses = (rows: RowLike[]) =>
  rows.map((row) => ({
    responseId: row.id,
    data: row.data as Record<string, any>,
    submittedAt: row.submittedAt,
  }));
