import { isStoredTimeValue, normalizeTimeValue, parseMatrixPair } from '@dculus/types';

export interface ResponseFilter {
  fieldId: string;
  operator: string;
  value?: string;
  values?: string[];
  dateRange?: { from?: string; to?: string };
  numberRange?: { min?: number; max?: number };
}

/** Per-value comparison inputs for a single operator evaluation — the subset of
 *  ResponseFilter that evaluateFilterOperator needs, independent of where fieldId
 *  resolution comes from (DB response object vs. a flat automation responseData map). */
export interface FilterOperatorInput {
  value?: string;
  values?: string[];
  dateRange?: { from?: string; to?: string };
  numberRange?: { min?: number; max?: number };
}

/**
 * Applies filters to response data based on various operators
 * @param responses - Array of response objects
 * @param filters - Array of filter criteria to apply
 * @param filterLogic - Logic to combine filters: 'AND' (all must pass) or 'OR' (any can pass)
 * @returns Filtered array of responses that match filter criteria
 */
/** An address answer is an object of text parts (the only object answer). */
const isPartsObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The non-blank, trimmed text parts of an address answer. */
const partTexts = (value: Record<string, unknown>): string[] =>
  Object.values(value)
    .filter((part): part is string => typeof part === 'string')
    .map((part) => part.trim())
    .filter((part) => part !== '');

const isValueEmpty = (value: unknown): boolean => {
  if (value === null || value === undefined) {
    return true;
  }
  if (typeof value === 'string') {
    return value.trim() === '';
  }
  if (Array.isArray(value)) {
    return value.length === 0;
  }
  // Plain objects only: a Date (lastEditedAt) or other instance has no own keys but is a value
  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return false;
    // An unanswered matrix is stored as {}
    if (Object.keys(value as object).length === 0) return true;
    // An address answer: an object whose text parts are all blank
    return isPartsObject(value) && partTexts(value).length === 0;
  }
  return false;
};

const toNumber = (value: unknown): number | null => {
  if (typeof value === 'number' && !isNaN(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return isNaN(parsed) ? null : parsed;
  }
  return null;
};

const parseFilterNumber = (value?: string): number | null => {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const parsed = Number(value);
  return isNaN(parsed) ? null : parsed;
};

// Parses a field or filter date value as local time.
// Date-only strings (YYYY-MM-DD) are anchored to local midnight so that
// users outside UTC don't get off-by-one day errors (the ES spec would
// otherwise parse them as UTC midnight, shifting the date for negative
// offsets like UTC-5).
const parseDate = (value: unknown): Date => {
  const asNum = Number(value);
  if (!isNaN(asNum) && asNum > 0) return new Date(asNum);
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(value + 'T00:00:00');
  }
  return new Date(String(value));
};

const SINGLE_VALUE_DATE_TIME_OPERATORS = new Set([
  'DATE_EQUALS',
  'DATE_BEFORE',
  'DATE_AFTER',
  'TIME_BEFORE',
  'TIME_AFTER',
  'MATRIX_IS',
  'MATRIX_IS_NOT',
  // Ranking "ranked first is ...": also a one-value comparison
  'RANKED_FIRST',
]);

export const isBlankDateTimeFilter = (filter: ResponseFilter): boolean =>
  SINGLE_VALUE_DATE_TIME_OPERATORS.has(filter.operator) &&
  (filter.value === undefined || filter.value === null || String(filter.value).trim() === '');

export function applyResponseFilters(
  responses: any[],
  filters?: ResponseFilter[],
  filterLogic: 'AND' | 'OR' = 'AND'
): any[] {
  // A single-value date/time comparison with a blank value is no filter at all — the SQL path drops
  // it too (buildRawSQLCondition returns no condition), so both paths return the same rows.
  filters = filters?.filter((f) => !isBlankDateTimeFilter(f));
  if (!filters || filters.length === 0) {
    return responses;
  }

  // Scope/toolbar filters (__submittedAt, __tags) always AND regardless of filterLogic
  const SCOPE_FIELD_IDS = new Set(['__submittedAt', '__tags', '__search']);
  const scopeFilters = filters.filter(f => SCOPE_FIELD_IDS.has(f.fieldId));
  const userFilters  = filters.filter(f => !SCOPE_FIELD_IDS.has(f.fieldId));

  return responses.filter(response => {
    // 1. Scope filters must ALL pass (always AND — date range is always a hard gate)
    if (scopeFilters.length > 0 && !scopeFilters.every(f => applyFilterToResponse(f, response))) {
      return false;
    }
    // 2. User field filters respect filterLogic (AND / OR)
    if (userFilters.length === 0) return true;
    const filterMethod = filterLogic === 'OR' ? 'some' : 'every';
    return userFilters[filterMethod](f => applyFilterToResponse(f, response));
  });
}

function applyFilterToResponse(filter: ResponseFilter, response: any): boolean {
      // Special case: filter on the submittedAt timestamp rather than a form field
      if (filter.fieldId === '__submittedAt') {
        const ts = parseDate(response.submittedAt ?? response.createdAt);
        switch (filter.operator) {
          case 'DATE_EQUALS': {
            if (!filter.value) return false;
            const fd = parseDate(filter.value);
            return ts.toDateString() === fd.toDateString();
          }
          case 'DATE_BEFORE':
            return filter.value ? ts < parseDate(filter.value) : false;
          case 'DATE_AFTER':
            return filter.value ? ts > parseDate(filter.value) : false;
          case 'DATE_BETWEEN': {
            const { from, to } = filter.dateRange || {};
            if (!from && !to) return false;
            if (from && ts < parseDate(from)) return false;
            if (to   && ts > parseDate(to))   return false;
            return true;
          }
          case 'DATE_TODAY': {
            const today = new Date();
            return ts.toDateString() === today.toDateString();
          }
          case 'DATE_LAST_N_DAYS': {
            const n = Math.max(1, parseInt(filter.value || '7', 10) || 7);
            const cutoff = new Date(Date.now() - n * 86_400_000);
            return ts >= cutoff;
          }
          default:
            return false;
        }
      }

      // Toolbar search: case-insensitive contains over the id and every top-level answer value
      if (filter.fieldId === '__search') {
        const term = filter.value?.trim().toLowerCase();
        if (!term) return true;
        if (String(response.id ?? '').toLowerCase().includes(term)) return true;
        const answers = response.responseData ?? response.data ?? {};
        return Object.values(answers).some(
          (v) => v != null && (typeof v === 'string' ? v : JSON.stringify(v)).toLowerCase().includes(term)
        );
      }

      // Tag filter: check response.tags array
      if (filter.fieldId === '__tags') {
        if (!filter.values || filter.values.length === 0) return false;
        const responseTags: { id: string }[] = response.tags ?? [];
        return filter.values.some(tagId => responseTags.some(t => t.id === tagId));
      }

      // Native Quiz (epic #289, Story 11): grade filters, for the in-memory
      // fallback path only (used when DB-level filtering throws). The
      // primary path is the SQL JOIN in responseQueryBuilder.ts — this exists
      // so the fallback degrades gracefully instead of crashing when a
      // grade filter is combined with something the fallback already covers.
      // `response.grade` is only populated by callers that explicitly
      // attached it; when absent these simply evaluate against `undefined`.
      if (filter.fieldId === '__gradePercentage') {
        return evaluateFilterOperator(filter.operator, response.grade?.percentage, filter);
      }
      if (filter.fieldId === '__gradePassed') {
        return evaluateFilterOperator(filter.operator, response.grade?.passed, filter);
      }
      if (filter.fieldId === '__gradeStatus') {
        return evaluateFilterOperator(filter.operator, response.grade?.status, filter);
      }
      if (filter.fieldId === '__gradeAttempt') {
        return evaluateFilterOperator(filter.operator, response.grade?.attemptNumber, filter);
      }

      // Response meta-filters (beyond quiz grading), same fallback convention as the grade
      // fields above: best-effort against optional attached properties (`.submissionAnalytics`,
      // `.lastEditedAt`/`.lastEditedByEmail`, `.completenessPercent`, `.isDuplicateEmail`,
      // `.pdfGeneratedByGenerator`) that only callers going through
      // responseFilterContext.ts's attachFilterContext actually populate — otherwise these
      // simply evaluate against undefined rather than crash. The primary, always-correct path
      // for all of these remains the SQL JOINs in responseQueryBuilder.ts.
      if (filter.fieldId === '__completionTimeSeconds') {
        return evaluateFilterOperator(filter.operator, response.submissionAnalytics?.completionTimeSeconds, filter);
      }
      if (filter.fieldId === '__browser') {
        return evaluateFilterOperator(filter.operator, response.submissionAnalytics?.browser, filter);
      }
      if (filter.fieldId === '__operatingSystem') {
        return evaluateFilterOperator(filter.operator, response.submissionAnalytics?.operatingSystem, filter);
      }
      if (filter.fieldId === '__country') {
        return evaluateFilterOperator(filter.operator, response.submissionAnalytics?.countryAlpha2, filter);
      }
      if (filter.fieldId === '__respondentType') {
        if (filter.operator !== 'EQUALS' || !filter.value) return false;
        const type = response.respondentUserId ? 'authenticated' : 'anonymous';
        return type === filter.value;
      }
      if (filter.fieldId === '__respondentEmail') {
        return evaluateFilterOperator(filter.operator, response.respondentEmail, filter);
      }
      if (filter.fieldId === '__duplicateEmail') {
        if (filter.operator !== 'EQUALS' || !filter.value) return false;
        // Matches the SQL builder's semantics: a response with no email matches
        // neither "Duplicate" nor "Unique" — the concept doesn't apply to it.
        if (!response.respondentEmail) return false;
        return String(!!response.isDuplicateEmail) === filter.value;
      }
      if (filter.fieldId === '__lastEditedAt') {
        return evaluateFilterOperator(filter.operator, response.lastEditedAt, filter);
      }
      if (filter.fieldId === '__lastEditedByEmail') {
        return evaluateFilterOperator(filter.operator, response.lastEditedByEmail, filter);
      }
      if (filter.fieldId === '__completenessPercent') {
        return evaluateFilterOperator(filter.operator, response.completenessPercent, filter);
      }
      if (filter.fieldId.startsWith('__pdfGenerated_')) {
        if (filter.operator !== 'EQUALS' || !filter.value) return false;
        const generatorId = filter.fieldId.slice('__pdfGenerated_'.length);
        const generated = !!response.pdfGeneratedByGenerator?.[generatorId];
        return String(generated) === filter.value;
      }

      // Get field value from response data (handles both 'data' and 'responseData' properties)
      const fieldValue =
        response.responseData?.[filter.fieldId] ??
        response.data?.[filter.fieldId];

      return evaluateFilterOperator(filter.operator, fieldValue, filter);
}

/**
 * Pure per-value comparison for a single filter operator against a single field value.
 * Shared by the Responses filter (applyFilterToResponse, above) and the automation
 * condition evaluator (services/automation/conditionEvaluator.ts) so the 22 operators'
 * semantics can never drift between the two callers.
 */
export function evaluateFilterOperator(
  operator: string,
  fieldValue: unknown,
  input: FilterOperatorInput
): boolean {
      switch (operator) {
        case 'IS_EMPTY':
          return isValueEmpty(fieldValue);

        case 'IS_NOT_EMPTY':
          return !isValueEmpty(fieldValue);

        case 'EQUALS':
          // Handle both string equality and array exact match
          if (Array.isArray(fieldValue) && input.values && input.values.length > 0) {
            // Array exact match: same length and same values (order-independent)
            if (fieldValue.length !== input.values.length) return false;
            const fieldValuesLower = fieldValue.map(v => String(v).toLowerCase()).sort();
            const filterValuesLower = input.values.map(v => String(v).toLowerCase()).sort();
            return fieldValuesLower.every((val, idx) => val === filterValuesLower[idx]);
          }
          // No value to compare against — skip (matches DB path behaviour)
          if (input.value === undefined && (!input.values || input.values.length === 0)) return false;
          // String equality
          return String(fieldValue).toLowerCase() === String(input.value || '').toLowerCase();

        case 'NOT_EQUALS':
          // Absent field values do not equal anything — treat as "not equal"
          if (isValueEmpty(fieldValue)) return true;
          return String(fieldValue).toLowerCase() !== String(input.value || '').toLowerCase();

        case 'CONTAINS':
          // Empty search value never matches (mirrors DB path which skips the filter)
          if (!input.value) return false;
          // Array fields: exact element match (mirrors DB path LOWER(elem) = $n)
          if (Array.isArray(fieldValue)) {
            return fieldValue.some(v => String(v).toLowerCase() === input.value!.toLowerCase());
          }
          // Address: any one part contains the text (mirrors the DB path's per-part ILIKE)
          if (isPartsObject(fieldValue)) {
            return partTexts(fieldValue).some(part => part.toLowerCase().includes(input.value!.toLowerCase()));
          }
          return !!fieldValue && String(fieldValue).toLowerCase().includes(input.value.toLowerCase());

        case 'NOT_CONTAINS':
          // Empty search value — nothing is "contained", so everything passes
          if (!input.value) return true;
          // Array fields: exact element match (mirrors DB path)
          if (Array.isArray(fieldValue)) {
            return !fieldValue.some(v => String(v).toLowerCase() === input.value!.toLowerCase());
          }
          if (isPartsObject(fieldValue)) {
            return !partTexts(fieldValue).some(part => part.toLowerCase().includes(input.value!.toLowerCase()));
          }
          return !fieldValue || !String(fieldValue).toLowerCase().includes(input.value.toLowerCase());

        case 'STARTS_WITH':
          return !!fieldValue && String(fieldValue).toLowerCase().startsWith(String(input.value || '').toLowerCase());

        case 'ENDS_WITH':
          return !!fieldValue && String(fieldValue).toLowerCase().endsWith(String(input.value || '').toLowerCase());

        case 'GREATER_THAN': {
          const filterNum = parseFilterNumber(input.value);
          if (filterNum === null) return false;
          const numValue = toNumber(fieldValue);
          return numValue !== null && numValue > filterNum;
        }

        case 'GREATER_THAN_OR_EQUAL': {
          const filterNum = parseFilterNumber(input.value);
          if (filterNum === null) return false;
          const numValue = toNumber(fieldValue);
          return numValue !== null && numValue >= filterNum;
        }

        case 'LESS_THAN': {
          const filterNum = parseFilterNumber(input.value);
          if (filterNum === null) return false;
          const numValue = toNumber(fieldValue);
          return numValue !== null && numValue < filterNum;
        }

        case 'LESS_THAN_OR_EQUAL': {
          const filterNum = parseFilterNumber(input.value);
          if (filterNum === null) return false;
          const numValue = toNumber(fieldValue);
          return numValue !== null && numValue <= filterNum;
        }

        case 'BETWEEN': {
          if (!input.numberRange) return false;
          const min = input.numberRange.min;
          const max = input.numberRange.max;
          // No bounds provided — nothing to filter (mirrors DB path which skips empty conditions)
          if (min === undefined && max === undefined) return false;
          const numValue3 = toNumber(fieldValue);
          if (numValue3 === null) return false;
          return (
            (min === undefined || numValue3 >= min) &&
            (max === undefined || numValue3 <= max)
          );
        }

        case 'DATE_EQUALS': {
          try {
            const fieldDate = parseDate(fieldValue);
            const compareDate = parseDate(input.value || '');
            if (isNaN(fieldDate.getTime()) || isNaN(compareDate.getTime())) return false;
            return fieldDate.toDateString() === compareDate.toDateString();
          } catch {
            return false;
          }
        }

        case 'DATE_BEFORE': {
          try {
            const fieldDate = parseDate(fieldValue);
            const compareDate = parseDate(input.value || '');
            if (isNaN(fieldDate.getTime()) || isNaN(compareDate.getTime())) return false;
            return fieldDate < compareDate;
          } catch {
            return false;
          }
        }

        case 'DATE_AFTER': {
          try {
            const fieldDate = parseDate(fieldValue);
            const compareDate = parseDate(input.value || '');
            if (isNaN(fieldDate.getTime()) || isNaN(compareDate.getTime())) return false;
            return fieldDate > compareDate;
          } catch {
            return false;
          }
        }

        // Matrix: the filter value is `rowId:columnId` ("row X is Y"). A row with no answer is "not Y".
        // A filled-in value that isn't a row/column pair matches nothing, as in the SQL path.
        case 'MATRIX_IS':
        case 'MATRIX_IS_NOT': {
          const pair = parseMatrixPair(input.value);
          if (!pair) return false;
          const answer =
            fieldValue && typeof fieldValue === 'object' && !Array.isArray(fieldValue)
              ? (fieldValue as Record<string, unknown>)[pair.rowId]
              : undefined;
          return operator === 'MATRIX_IS' ? answer === pair.columnId : answer !== pair.columnId;
        }

        // Time of day: zero-padded 24-hour "HH:mm" compares as text; mirrors the DB path, where
        // a stored value of any other shape never matches.
        case 'TIME_BEFORE':
        case 'TIME_AFTER': {
          const wanted = normalizeTimeValue(input.value ?? '');
          if (!wanted || !isStoredTimeValue(fieldValue)) return false;
          return operator === 'TIME_BEFORE' ? fieldValue < wanted : fieldValue > wanted;
        }

        // Ranking: the stored answer is the options in rank order, so "ranked first" is element 0
        case 'RANKED_FIRST':
          return (
            Array.isArray(fieldValue) &&
            typeof fieldValue[0] === 'string' &&
            fieldValue[0].toLowerCase() === String(input.value ?? '').toLowerCase()
          );

        case 'DATE_BETWEEN': {
          if (!input.dateRange) return false;
          try {
            const fieldDate = parseDate(fieldValue);
            if (isNaN(fieldDate.getTime())) return false;

            const fromDate = input.dateRange.from ? parseDate(input.dateRange.from) : null;
            const toDate = input.dateRange.to ? parseDate(input.dateRange.to) : null;

            if ((fromDate && isNaN(fromDate.getTime())) || (toDate && isNaN(toDate.getTime()))) {
              return false;
            }

            return (!fromDate || fieldDate >= fromDate) && (!toDate || fieldDate <= toDate);
          } catch {
            return false;
          }
        }

        case 'DATE_TODAY': {
          try {
            const fieldDate = parseDate(fieldValue);
            if (isNaN(fieldDate.getTime())) return false;
            const today = new Date();
            return fieldDate.toDateString() === today.toDateString();
          } catch {
            return false;
          }
        }

        case 'DATE_LAST_N_DAYS': {
          try {
            const fieldDate = parseDate(fieldValue);
            if (isNaN(fieldDate.getTime())) return false;
            const days = parseInt(input.value || '7', 10);
            if (isNaN(days) || days < 0) return false;
            const now = new Date();
            const startDate = new Date(now);
            startDate.setDate(startDate.getDate() - days);
            startDate.setHours(0, 0, 0, 0);
            return fieldDate >= startDate && fieldDate <= now;
          } catch {
            return false;
          }
        }

        case 'IN': {
          // For arrays (checkbox fields), check if any selected value matches
          if (Array.isArray(fieldValue)) {
            return input.values?.some(value =>
              fieldValue.some(v => String(v).toLowerCase() === String(value).toLowerCase())
            ) ?? false;
          }
          // For strings (select/radio fields)
          return input.values?.some(value =>
            String(fieldValue).toLowerCase() === String(value).toLowerCase()
          ) ?? false;
        }

        case 'NOT_IN': {
          // For arrays (checkbox fields)
          if (Array.isArray(fieldValue)) {
            return !(input.values?.some(value =>
              fieldValue.some(v => String(v).toLowerCase() === String(value).toLowerCase())
            ) ?? false);
          }
          // For strings (select/radio fields)
          return !(input.values?.some(value =>
            String(fieldValue).toLowerCase() === String(value).toLowerCase()
          ) ?? false);
        }

        case 'CONTAINS_ALL': {
          // Check if array contains ALL of the specified values
          if (!input.values || input.values.length === 0) return false;
          if (!Array.isArray(fieldValue)) return false;

          const fieldValuesLower = fieldValue.map(v => String(v).toLowerCase());
          return input.values.every(value =>
            fieldValuesLower.includes(String(value).toLowerCase())
          );
        }

        default:
          return false;
      }
}
