/**
 * Response Query Builder Service - PostgreSQL Version
 * 
 * Builds dynamic PostgreSQL queries for filtering form responses at the database level.
 * Leverages PostgreSQL's JSONB operators and raw SQL for efficient JSON field querying.
 * 
 * Strategy:
 * - Use raw SQL with Prisma's $queryRaw for JSONB filtering
 * - All filtering is done at database level (no memory filtering)
 * - Supports case-insensitive text, numeric comparisons, date ranges, arrays
 * 
 * PostgreSQL JSONB Advantages:
 * - Native JSONB type with specialized operators (@>, ->, ->>, etc.)
 * - LOWER(), CAST(), ILIKE for case-insensitive and type-aware operations
 * - GIN indexes on JSONB columns for fast querying
 * - Full-text search capabilities
 */

import { normalizeTimeValue, parseMatrixPair } from '@dculus/types';
import { ResponseFilter, isBlankDateTimeFilter } from './responseFilterService.js';

const SAFE_FIELD_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

// Stored answers are respondent-controlled, so every cast in the generated SQL is guarded by a
// fully anchored regex that only matches values the cast is guaranteed to accept. A value that
// merely looks like a date/number (e.g. 2024-99-99, a 30-digit epoch) must not make the whole
// statement fail, which would force callers onto the in-memory fallback for the entire form.
const LEAP_YEAR = '([0-9]{2}(0[48]|[2468][048]|[13579][26])|([02468][048]|[13579][26])00)';
const YMD_DATE =
  '(' + '[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|1[0-9]|2[0-8])' +
  '|[0-9]{4}-(0[13-9]|1[0-2])-(29|30)' +
  '|[0-9]{4}-(0[13578]|1[02])-31' +
  '|' + LEAP_YEAR + '-02-29' + ')';
const TIME_SUFFIX =
  '(([T ]([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9]([.][0-9]{1,6})?)?)(Z|[+-](0[0-9]|1[0-4])(:?[0-5][0-9])?)?)?';
const YMD_SQL_REGEX = `^${YMD_DATE}${TIME_SUFFIX}$`;
/** A stored time-field answer: 24-hour "HH:mm". */
const TIME_SQL_REGEX = '^([01][0-9]|2[0-3]):[0-5][0-9]$';
const EPOCH_SQL_REGEX = '^[0-9]{1,15}$';
const NUMERIC_SQL_REGEX = '^-?[0-9]{1,30}([.][0-9]{1,30})?$';

/**
 * A time comparison whose value is filled in but is not a time matches nothing, as in the in-memory
 * path (responseFilterService). A blank date/time value is no filter at all in both paths.
 */
const NO_MATCH = { sql: 'FALSE', values: [] as string[] };

/** True when every text part of an address object (the jsonb at `accessor`) is blank. */
const addressAllBlankSql = (accessor: string): string =>
  `NOT EXISTS (SELECT 1 FROM jsonb_each_text(${accessor}) AS part(key, val) WHERE btrim(val) <> '')`;

/** Escape LIKE/ILIKE wildcards so a user's `%` or `_` matches literally, as the in-memory path does. */
const escapeLike = (value: string): string => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
export const SQL_SAFE_CAST_PATTERNS = {
  ymd: YMD_SQL_REGEX,
  epoch: EPOCH_SQL_REGEX,
  numeric: NUMERIC_SQL_REGEX,
};

const ensureSafeFieldId = (fieldId: string): string => {
  if (!SAFE_FIELD_ID_PATTERN.test(fieldId)) {
    throw new Error(`Invalid fieldId "${fieldId}"`);
  }
  return fieldId;
};

// For PostgreSQL, we return SQL conditions and parameters
export interface RawSQLFilter {
  conditions: string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  params: any[];
}

/**
 * Native Quiz (epic #289, Story 11): special fieldIds for filtering on a
 * response's ResponseGrade row, mirroring the existing __submittedAt/__tags
 * convention for non-form-field filters. Handled with a LEFT JOIN against
 * "response_grade" (aliased `rg`) rather than the JSONB `data` column, since
 * grade fields are real indexed columns, not respondent-submitted JSON.
 */
export const GRADE_FIELD_IDS = new Set([
  '__gradePercentage',
  '__gradePassed',
  '__gradeStatus',
  '__gradeAttempt',
]);

/**
 * Raw SQL join fragment shared by every grade-aware query. `"response".id` is
 * used (rather than a bare `id`) so it stays unambiguous once the join brings
 * response_grade's own `id`/`formId` columns into scope — valid even when no
 * join is present, since Postgres accepts a table's own name as its implicit
 * range variable.
 */
export const RESPONSE_GRADE_JOIN = 'LEFT JOIN "response_grade" rg ON rg."responseId" = "response".id';

/** Whether any filter in the list targets a grade field (Story 11) — used to decide whether to add RESPONSE_GRADE_JOIN. */
export function filtersNeedGradeJoin(filters?: ResponseFilter[]): boolean {
  return !!filters?.some((f) => GRADE_FIELD_IDS.has(f.fieldId));
}

/**
 * Response meta-filters (beyond quiz grading) — special fieldIds mirroring the
 * __submittedAt/__tags/__grade* convention above. Each group is backed by its own
 * LEFT JOIN, added only when a filter actually references one of its fieldIds so a
 * form that never uses them sees no SQL change at all (same "additive, zero cost
 * when unused" guarantee as RESPONSE_GRADE_JOIN).
 */
export const SUBMISSION_ANALYTICS_FIELD_IDS = new Set([
  '__completionTimeSeconds',
  '__browser',
  '__operatingSystem',
  '__country',
]);

export const LAST_EDIT_FIELD_IDS = new Set(['__lastEditedAt', '__lastEditedByEmail']);

export const PDF_GENERATED_FIELD_PREFIX = '__pdfGenerated_';

/** LEFT JOIN against the response's 1:1 submission-analytics row (device/geo/completion time). */
export const RESPONSE_SUBMISSION_ANALYTICS_JOIN =
  'LEFT JOIN "form_submission_analytics" fsa ON fsa."responseId" = "response".id';

/**
 * LEFT JOIN LATERAL pulling just the most recent edit-history row per response (and its
 * editor's email) — a LATERAL rather than a plain join because "most recent" needs an
 * ORDER BY + LIMIT 1 per response, which a plain JOIN can't express.
 */
export const RESPONSE_LAST_EDIT_JOIN =
  'LEFT JOIN LATERAL (' +
  'SELECT reh."editedAt" AS "editedAt", u.email AS "editedByEmail" ' +
  'FROM "response_edit_history" reh ' +
  'LEFT JOIN "user" u ON u.id = reh."editedById" ' +
  'WHERE reh."responseId" = "response".id ' +
  'ORDER BY reh."editedAt" DESC LIMIT 1' +
  ') leh ON true';

/** LEFT JOIN against the form's cached field count, used to compute __completenessPercent. */
export const RESPONSE_FORM_METADATA_JOIN =
  'LEFT JOIN "form_metadata" fm ON fm."formId" = "response"."formId"';

/** SQL expression for __completenessPercent: non-empty top-level keys in `data`, as a % of the form's cached field count. */
const COMPLETENESS_PERCENT_EXPR =
  '((SELECT COUNT(*) FROM jsonb_each("response".data) e ' +
  "WHERE e.value IS NOT NULL AND e.value <> 'null'::jsonb AND e.value <> '\"\"'::jsonb" +
  ')::numeric / NULLIF(fm."fieldCount", 0) * 100)';

export function filtersNeedSubmissionAnalyticsJoin(filters?: ResponseFilter[]): boolean {
  return !!filters?.some((f) => SUBMISSION_ANALYTICS_FIELD_IDS.has(f.fieldId));
}

export function filtersNeedLastEditJoin(filters?: ResponseFilter[]): boolean {
  return !!filters?.some((f) => LAST_EDIT_FIELD_IDS.has(f.fieldId));
}

export function filtersNeedFormMetadataJoin(filters?: ResponseFilter[]): boolean {
  return !!filters?.some((f) => f.fieldId === '__completenessPercent');
}

/**
 * Composes every LEFT JOIN a filter/sort set actually needs into one clause. Replaces the
 * single-purpose "gradeJoinNeeded ? RESPONSE_GRADE_JOIN : ''" check that predates the meta
 * filters above — a form that filters on none of them gets the exact same SQL as before.
 */
export function buildJoinClause(filters?: ResponseFilter[], needsGradeJoin = false): string {
  const joins: string[] = [];
  if (filtersNeedGradeJoin(filters) || needsGradeJoin) joins.push(RESPONSE_GRADE_JOIN);
  if (filtersNeedSubmissionAnalyticsJoin(filters)) joins.push(RESPONSE_SUBMISSION_ANALYTICS_JOIN);
  if (filtersNeedLastEditJoin(filters)) joins.push(RESPONSE_LAST_EDIT_JOIN);
  if (filtersNeedFormMetadataJoin(filters)) joins.push(RESPONSE_FORM_METADATA_JOIN);
  return joins.join(' ');
}

/** The non-dynamic (static-id) response/respondent fieldIds — __duplicateEmail,
 * __respondentType, __respondentEmail need no join, so they aren't in any of the
 * Set-based join checks above, but still need to be recognized as meta (not form-data)
 * fieldIds by the in-memory context-attachment path. __pdfGenerated_* is dynamic and
 * checked separately via its prefix. */
export const RESPONDENT_META_FIELD_IDS = new Set([
  '__respondentType',
  '__respondentEmail',
  '__duplicateEmail',
]);

export const COMPLETENESS_FIELD_ID = '__completenessPercent';

/** Synthetic scope filter behind the Responses toolbar search box: case-insensitive "contains"
 * over the response id and every top-level answer value. Always ANDed with the other filters. */
export const SEARCH_FIELD_ID = '__search';

/** Escapes LIKE/ILIKE wildcards so a search for "50%" or "a_b" matches literally. */
export function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function isPdfGeneratedFieldId(fieldId: string): boolean {
  return fieldId.startsWith(PDF_GENERATED_FIELD_PREFIX);
}

export function pdfGeneratorIdFromFieldId(fieldId: string): string {
  return fieldId.slice(PDF_GENERATED_FIELD_PREFIX.length);
}

/** Every special (non-form-field) fieldId this module understands, used by the in-memory
 * context-attachment path to know when a response needs enrichment before filtering. */
export function isMetaFilterFieldId(fieldId: string): boolean {
  return (
    fieldId === '__submittedAt' ||
    fieldId === '__tags' ||
    fieldId === SEARCH_FIELD_ID ||
    GRADE_FIELD_IDS.has(fieldId) ||
    SUBMISSION_ANALYTICS_FIELD_IDS.has(fieldId) ||
    LAST_EDIT_FIELD_IDS.has(fieldId) ||
    RESPONDENT_META_FIELD_IDS.has(fieldId) ||
    fieldId === COMPLETENESS_FIELD_ID ||
    isPdfGeneratedFieldId(fieldId)
  );
}

/**
 * Determines if filters can be fully executed at database level
 * With raw PostgreSQL queries, ALL filters can be executed at database level
 */
export function canFilterAtDatabase(_filters?: ResponseFilter[]): boolean {
  // All filters can be executed at database level using raw SQL
  return true;
}

/**
 * Builds raw SQL WHERE conditions for response filtering
 * Returns SQL conditions array and parameter values
 * @param filterLogic - 'AND' or 'OR' to combine multiple filter conditions (currently only used in service layer)
 */
export function buildPostgreSQLFilter(
  formId: string,
  filters?: ResponseFilter[],
  _filterLogic: 'AND' | 'OR' = 'AND'
): RawSQLFilter {
  const sqlConditions: string[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const params: any[] = [formId]; // Start with formId as first parameter
  let paramIndex = 2; // PostgreSQL uses $1, $2, etc. ($1 is formId)

  if (!filters || filters.length === 0) {
    return { conditions: [], params: [formId] };
  }

  for (const filter of filters) {
    const { sql, values } = buildRawSQLCondition(filter, paramIndex);
    if (sql) {
      sqlConditions.push(sql);
      params.push(...values);
      paramIndex += values.length;
    }
  }

  return {
    conditions: sqlConditions,
    params,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildSubmittedAtCondition(filter: ResponseFilter, startIndex: number): { sql: string; values: any[] } {
  const col = '"submittedAt"';
  switch (filter.operator) {
    case 'DATE_EQUALS':
      if (isBlankDateTimeFilter(filter)) return { sql: '', values: [] };
      return { sql: `DATE(${col}) = DATE($${startIndex}::timestamptz)`, values: [filter.value] };
    case 'DATE_BEFORE':
      if (isBlankDateTimeFilter(filter)) return { sql: '', values: [] };
      return { sql: `${col} < $${startIndex}::timestamptz`, values: [filter.value] };
    case 'DATE_AFTER':
      if (isBlankDateTimeFilter(filter)) return { sql: '', values: [] };
      return { sql: `${col} > $${startIndex}::timestamptz`, values: [filter.value] };
    case 'DATE_BETWEEN': {
      if (!filter.dateRange) return { sql: '', values: [] };
      const parts: string[] = [];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const vals: any[] = [];
      let idx = startIndex;
      if (filter.dateRange.from) { parts.push(`${col} >= $${idx}::timestamptz`); vals.push(filter.dateRange.from); idx++; }
      if (filter.dateRange.to)   { parts.push(`${col} <= $${idx}::timestamptz`); vals.push(filter.dateRange.to); }
      return parts.length ? { sql: `(${parts.join(' AND ')})`, values: vals } : { sql: '', values: [] };
    }
    case 'DATE_TODAY':
      return { sql: `DATE(${col}) = CURRENT_DATE`, values: [] };
    case 'DATE_LAST_N_DAYS': {
      const n = Math.max(1, parseInt(filter.value || '7', 10) || 7);
      return { sql: `${col} >= NOW() - ($${startIndex} || ' days')::interval`, values: [String(n)] };
    }
    default:
      return { sql: '', values: [] };
  }
}

/**
 * Grade percentage filter (0..100), built against the joined `rg` alias.
 * Native Quiz (epic #289, Story 11).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildGradePercentageCondition(filter: ResponseFilter, startIndex: number): { sql: string; values: any[] } {
  switch (filter.operator) {
    case 'EQUALS':
      if (filter.value === undefined) return { sql: '', values: [] };
      return { sql: `rg.percentage = $${startIndex}::numeric`, values: [filter.value] };
    case 'NOT_EQUALS':
      if (filter.value === undefined) return { sql: '', values: [] };
      return { sql: `(rg.percentage IS NULL OR rg.percentage != $${startIndex}::numeric)`, values: [filter.value] };
    case 'GREATER_THAN':
      if (filter.value === undefined) return { sql: '', values: [] };
      return { sql: `rg.percentage > $${startIndex}::numeric`, values: [filter.value] };
    case 'GREATER_THAN_OR_EQUAL':
      if (filter.value === undefined) return { sql: '', values: [] };
      return { sql: `rg.percentage >= $${startIndex}::numeric`, values: [filter.value] };
    case 'LESS_THAN':
      if (filter.value === undefined) return { sql: '', values: [] };
      return { sql: `rg.percentage < $${startIndex}::numeric`, values: [filter.value] };
    case 'LESS_THAN_OR_EQUAL':
      if (filter.value === undefined) return { sql: '', values: [] };
      return { sql: `rg.percentage <= $${startIndex}::numeric`, values: [filter.value] };
    case 'BETWEEN': {
      if (!filter.numberRange) return { sql: '', values: [] };
      const conditions: string[] = [];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const values: any[] = [];
      let idx = startIndex;
      if (filter.numberRange.min !== undefined) {
        conditions.push(`rg.percentage >= $${idx}::numeric`);
        values.push(filter.numberRange.min);
        idx++;
      }
      if (filter.numberRange.max !== undefined) {
        conditions.push(`rg.percentage <= $${idx}::numeric`);
        values.push(filter.numberRange.max);
      }
      if (conditions.length === 0) return { sql: '', values: [] };
      return { sql: `(${conditions.join(' AND ')})`, values };
    }
    default:
      return { sql: '', values: [] };
  }
}

/** Grade pass/fail filter. Native Quiz (epic #289, Story 11). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildGradePassedCondition(filter: ResponseFilter, startIndex: number): { sql: string; values: any[] } {
  if (filter.operator !== 'EQUALS' || filter.value === undefined) return { sql: '', values: [] };
  const boolValue = filter.value === 'true';
  return { sql: `rg.passed = $${startIndex}::boolean`, values: [boolValue] };
}

/** Grade status filter (AUTO_GRADED / NEEDS_REVIEW / REVIEWED / RELEASED). Native Quiz (epic #289, Story 11). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildGradeStatusCondition(filter: ResponseFilter, startIndex: number): { sql: string; values: any[] } {
  switch (filter.operator) {
    case 'EQUALS':
      if (!filter.value) return { sql: '', values: [] };
      return { sql: `rg.status = $${startIndex}`, values: [filter.value] };
    case 'NOT_EQUALS':
      if (!filter.value) return { sql: '', values: [] };
      return { sql: `(rg.status IS NULL OR rg.status != $${startIndex})`, values: [filter.value] };
    case 'IN': {
      if (!filter.values || filter.values.length === 0) return { sql: '', values: [] };
      const placeholders = filter.values.map((_, i) => `$${startIndex + i}`).join(', ');
      return { sql: `rg.status = ANY(ARRAY[${placeholders}]::text[])`, values: filter.values };
    }
    case 'NOT_IN': {
      if (!filter.values || filter.values.length === 0) return { sql: '', values: [] };
      const placeholders = filter.values.map((_, i) => `$${startIndex + i}`).join(', ');
      return {
        sql: `(rg.status IS NULL OR NOT (rg.status = ANY(ARRAY[${placeholders}]::text[])))`,
        values: filter.values,
      };
    }
    default:
      return { sql: '', values: [] };
  }
}

/**
 * Generic builders for the meta filters below — each operates on a plain SQL
 * column/expression (already table-qualified) rather than a JSONB accessor, so they're
 * shared across every meta field of a given kind instead of one bespoke function per field.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildTextColumnCondition(col: string, filter: ResponseFilter, startIndex: number): { sql: string; values: any[] } {
  switch (filter.operator) {
    case 'IS_EMPTY':
      return { sql: `(${col} IS NULL OR ${col} = '')`, values: [] };
    case 'IS_NOT_EMPTY':
      return { sql: `(${col} IS NOT NULL AND ${col} != '')`, values: [] };
    case 'EQUALS':
      if (!filter.value) return { sql: '', values: [] };
      return { sql: `LOWER(${col}) = LOWER($${startIndex})`, values: [String(filter.value)] };
    case 'NOT_EQUALS':
      if (!filter.value) return { sql: '', values: [] };
      return { sql: `(${col} IS NULL OR LOWER(${col}) != LOWER($${startIndex}))`, values: [String(filter.value)] };
    case 'CONTAINS':
      if (!filter.value) return { sql: '', values: [] };
      return { sql: `${col} ILIKE $${startIndex} ESCAPE '\\'`, values: [`%${escapeLike(String(filter.value))}%`] };
    case 'NOT_CONTAINS':
      if (!filter.value) return { sql: '', values: [] };
      return { sql: `(${col} IS NULL OR ${col} NOT ILIKE $${startIndex} ESCAPE '\\')`, values: [`%${escapeLike(String(filter.value))}%`] };
    case 'STARTS_WITH':
      if (!filter.value) return { sql: '', values: [] };
      return { sql: `${col} ILIKE $${startIndex} ESCAPE '\\'`, values: [`${escapeLike(String(filter.value))}%`] };
    case 'ENDS_WITH':
      if (!filter.value) return { sql: '', values: [] };
      return { sql: `${col} ILIKE $${startIndex} ESCAPE '\\'`, values: [`%${escapeLike(String(filter.value))}`] };
    default:
      return { sql: '', values: [] };
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildNumberColumnCondition(
  expr: string,
  filter: ResponseFilter,
  startIndex: number,
  opts: { allowEmpty: boolean } = { allowEmpty: true }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): { sql: string; values: any[] } {
  switch (filter.operator) {
    case 'IS_EMPTY':
      return opts.allowEmpty ? { sql: `${expr} IS NULL`, values: [] } : { sql: '', values: [] };
    case 'IS_NOT_EMPTY':
      return opts.allowEmpty ? { sql: `${expr} IS NOT NULL`, values: [] } : { sql: '', values: [] };
    case 'EQUALS':
      if (filter.value === undefined) return { sql: '', values: [] };
      return { sql: `${expr} = $${startIndex}::numeric`, values: [filter.value] };
    case 'NOT_EQUALS':
      if (filter.value === undefined) return { sql: '', values: [] };
      return { sql: `(${expr} IS NULL OR ${expr} != $${startIndex}::numeric)`, values: [filter.value] };
    case 'GREATER_THAN':
      if (filter.value === undefined) return { sql: '', values: [] };
      return { sql: `${expr} > $${startIndex}::numeric`, values: [filter.value] };
    case 'GREATER_THAN_OR_EQUAL':
      if (filter.value === undefined) return { sql: '', values: [] };
      return { sql: `${expr} >= $${startIndex}::numeric`, values: [filter.value] };
    case 'LESS_THAN':
      if (filter.value === undefined) return { sql: '', values: [] };
      return { sql: `${expr} < $${startIndex}::numeric`, values: [filter.value] };
    case 'LESS_THAN_OR_EQUAL':
      if (filter.value === undefined) return { sql: '', values: [] };
      return { sql: `${expr} <= $${startIndex}::numeric`, values: [filter.value] };
    case 'BETWEEN': {
      if (!filter.numberRange) return { sql: '', values: [] };
      const conditions: string[] = [];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const values: any[] = [];
      let idx = startIndex;
      if (filter.numberRange.min !== undefined) {
        conditions.push(`${expr} >= $${idx}::numeric`);
        values.push(filter.numberRange.min);
        idx++;
      }
      if (filter.numberRange.max !== undefined) {
        conditions.push(`${expr} <= $${idx}::numeric`);
        values.push(filter.numberRange.max);
      }
      if (conditions.length === 0) return { sql: '', values: [] };
      return { sql: `(${conditions.join(' AND ')})`, values };
    }
    default:
      return { sql: '', values: [] };
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildDateColumnCondition(col: string, filter: ResponseFilter, startIndex: number): { sql: string; values: any[] } {
  switch (filter.operator) {
    case 'IS_EMPTY':
      return { sql: `${col} IS NULL`, values: [] };
    case 'IS_NOT_EMPTY':
      return { sql: `${col} IS NOT NULL`, values: [] };
    case 'DATE_EQUALS':
      if (isBlankDateTimeFilter(filter)) return { sql: '', values: [] };
      return { sql: `DATE(${col}) = DATE($${startIndex}::timestamptz)`, values: [filter.value] };
    case 'DATE_BEFORE':
      if (isBlankDateTimeFilter(filter)) return { sql: '', values: [] };
      return { sql: `${col} < $${startIndex}::timestamptz`, values: [filter.value] };
    case 'DATE_AFTER':
      if (isBlankDateTimeFilter(filter)) return { sql: '', values: [] };
      return { sql: `${col} > $${startIndex}::timestamptz`, values: [filter.value] };
    case 'DATE_BETWEEN': {
      if (!filter.dateRange) return { sql: '', values: [] };
      const parts: string[] = [];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const vals: any[] = [];
      let idx = startIndex;
      if (filter.dateRange.from) { parts.push(`${col} >= $${idx}::timestamptz`); vals.push(filter.dateRange.from); idx++; }
      if (filter.dateRange.to)   { parts.push(`${col} <= $${idx}::timestamptz`); vals.push(filter.dateRange.to); }
      return parts.length ? { sql: `(${parts.join(' AND ')})`, values: vals } : { sql: '', values: [] };
    }
    case 'DATE_TODAY':
      return { sql: `DATE(${col}) = CURRENT_DATE`, values: [] };
    case 'DATE_LAST_N_DAYS': {
      const n = Math.max(1, parseInt(filter.value || '7', 10) || 7);
      return { sql: `${col} >= NOW() - ($${startIndex} || ' days')::interval`, values: [String(n)] };
    }
    default:
      return { sql: '', values: [] };
  }
}

const ensureSafeGeneratorId = (id: string): string => {
  if (!SAFE_FIELD_ID_PATTERN.test(id)) {
    throw new Error(`Invalid PDF generator id "${id}"`);
  }
  return id;
};

/**
 * Builds raw SQL condition for a single filter
 * Returns SQL string with PostgreSQL placeholders ($1, $2, etc.) and parameter values
 */
export function buildRawSQLCondition(
  filter: ResponseFilter,
  startIndex: number
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): { sql: string; values: any[] } {
  if (filter.fieldId === '__submittedAt') {
    return buildSubmittedAtCondition(filter, startIndex);
  }

  if (filter.fieldId === SEARCH_FIELD_ID) {
    const term = filter.value?.trim();
    if (!term) return { sql: '', values: [] };
    const placeholder = `$${startIndex}`;
    return {
      sql: `("response".id ILIKE ${placeholder} OR EXISTS (
        SELECT 1 FROM jsonb_each_text(
          CASE WHEN jsonb_typeof("response"."data") = 'object' THEN "response"."data" ELSE '{}'::jsonb END
        ) AS kv WHERE kv.value ILIKE ${placeholder}
      ))`,
      values: [`%${escapeLikePattern(term)}%`],
    };
  }

  if (filter.fieldId === '__tags') {
    if (!filter.values || filter.values.length === 0) return { sql: '', values: [] };
    const placeholders = filter.values.map((_, i) => `$${startIndex + i}`).join(', ');
    return {
      sql: `EXISTS (
        SELECT 1 FROM "response_tag_assignment" rta
        WHERE rta."responseId" = "response".id
        AND rta."tagId" = ANY(ARRAY[${placeholders}]::text[])
      )`,
      values: filter.values,
    };
  }

  if (filter.fieldId === '__gradePercentage') {
    if (filter.operator === 'IS_EMPTY') return { sql: 'rg.percentage IS NULL', values: [] };
    if (filter.operator === 'IS_NOT_EMPTY') return { sql: 'rg.percentage IS NOT NULL', values: [] };
    return buildGradePercentageCondition(filter, startIndex);
  }

  if (filter.fieldId === '__gradePassed') {
    if (filter.operator === 'IS_EMPTY') return { sql: 'rg.passed IS NULL', values: [] };
    if (filter.operator === 'IS_NOT_EMPTY') return { sql: 'rg.passed IS NOT NULL', values: [] };
    return buildGradePassedCondition(filter, startIndex);
  }

  if (filter.fieldId === '__gradeStatus') {
    if (filter.operator === 'IS_EMPTY') return { sql: 'rg.status IS NULL', values: [] };
    if (filter.operator === 'IS_NOT_EMPTY') return { sql: 'rg.status IS NOT NULL', values: [] };
    return buildGradeStatusCondition(filter, startIndex);
  }

  // Native Quiz: attempt number, for retake-enabled quizzes. Same rg join as the three fields above.
  if (filter.fieldId === '__gradeAttempt') {
    return buildNumberColumnCondition('rg."attemptNumber"', filter, startIndex);
  }

  if (filter.fieldId === '__completionTimeSeconds') {
    return buildNumberColumnCondition('fsa."completionTimeSeconds"', filter, startIndex);
  }
  if (filter.fieldId === '__browser') {
    return buildTextColumnCondition('fsa.browser', filter, startIndex);
  }
  if (filter.fieldId === '__operatingSystem') {
    return buildTextColumnCondition('fsa."operatingSystem"', filter, startIndex);
  }
  if (filter.fieldId === '__country') {
    return buildTextColumnCondition('fsa."countryAlpha2"', filter, startIndex);
  }

  // Respondent identity: derived from whether the response carries an authenticated
  // respondentUserId (only ever set when the form's accessControl setting is enabled).
  if (filter.fieldId === '__respondentType') {
    if (filter.operator !== 'EQUALS' || !filter.value) return { sql: '', values: [] };
    return filter.value === 'authenticated'
      ? { sql: '"response"."respondentUserId" IS NOT NULL', values: [] }
      : { sql: '"response"."respondentUserId" IS NULL', values: [] };
  }
  if (filter.fieldId === '__respondentEmail') {
    return buildTextColumnCondition('"response"."respondentEmail"', filter, startIndex);
  }

  // Same email submitted more than once for this form (non-deleted responses only).
  // A response with no respondentEmail matches neither "Duplicate" nor "Unique" — the
  // concept doesn't apply to it.
  if (filter.fieldId === '__duplicateEmail') {
    if (filter.operator !== 'EQUALS' || !filter.value) return { sql: '', values: [] };
    const dupExists = `EXISTS (
      SELECT 1 FROM "response" r2
      WHERE r2."formId" = "response"."formId"
        AND r2.id <> "response".id
        AND r2."deletedAt" IS NULL
        AND r2."respondentEmail" = "response"."respondentEmail"
    )`;
    const hasEmail = `"response"."respondentEmail" IS NOT NULL`;
    return filter.value === 'true'
      ? { sql: `(${hasEmail} AND ${dupExists})`, values: [] }
      : { sql: `(${hasEmail} AND NOT ${dupExists})`, values: [] };
  }

  if (filter.fieldId === '__lastEditedAt') {
    return buildDateColumnCondition('leh."editedAt"', filter, startIndex);
  }
  if (filter.fieldId === '__lastEditedByEmail') {
    return buildTextColumnCondition('leh."editedByEmail"', filter, startIndex);
  }

  // Non-empty top-level keys in `data`, as a % of the form's cached field count
  // (form_metadata.fieldCount) — an approximation of "fillable fields answered", not exact
  // (fieldCount includes non-fillable rich-text fields too), but close enough to be useful
  // and avoids re-parsing the form schema per response.
  if (filter.fieldId === '__completenessPercent') {
    return buildNumberColumnCondition(COMPLETENESS_PERCENT_EXPR, filter, startIndex, { allowEmpty: false });
  }

  // Dynamic, one per PdfGenerator: whether this response already has a successfully
  // generated PDF from that generator. generatorId is passed as a bound parameter, never
  // interpolated into the SQL string, even though ensureSafeGeneratorId also validates it.
  if (filter.fieldId.startsWith(PDF_GENERATED_FIELD_PREFIX)) {
    const generatorId = ensureSafeGeneratorId(filter.fieldId.slice(PDF_GENERATED_FIELD_PREFIX.length));
    if (filter.operator !== 'EQUALS' || !filter.value) return { sql: '', values: [] };
    const genExists = `EXISTS (
      SELECT 1 FROM "pdf_generation_result" pgr
      WHERE pgr."generatorId" = $${startIndex}
        AND pgr."responseId" = "response".id
        AND pgr.status = 'success'
    )`;
    return filter.value === 'true'
      ? { sql: genExists, values: [generatorId] }
      : { sql: `NOT ${genExists}`, values: [generatorId] };
  }

  const safeFieldId = ensureSafeFieldId(filter.fieldId);
  const jsonAccessor = `data->'${safeFieldId}'`;
  const textAccessor = `data->>'${safeFieldId}'`;

  switch (filter.operator) {
    case 'IS_EMPTY':
      // Check if field is null, empty string, or empty array
      return {
        sql: `(
          ${jsonAccessor} IS NULL OR 
          ${textAccessor} = '' OR
          (jsonb_typeof(${jsonAccessor}) = 'array' AND jsonb_array_length(${jsonAccessor}) = 0) OR
          (jsonb_typeof(${jsonAccessor}) = 'object' AND (${jsonAccessor} = '{}'::jsonb OR ${addressAllBlankSql(jsonAccessor)}))
        )`,
        values: [],
      };

    case 'IS_NOT_EMPTY':
      // Check if field exists, is not empty, and not an empty array
      return {
        sql: `(
          ${jsonAccessor} IS NOT NULL AND 
          ${textAccessor} != '' AND
          NOT (jsonb_typeof(${jsonAccessor}) = 'array' AND jsonb_array_length(${jsonAccessor}) = 0) AND
          NOT (jsonb_typeof(${jsonAccessor}) = 'object' AND (${jsonAccessor} = '{}'::jsonb OR ${addressAllBlankSql(jsonAccessor)}))
        )`,
        values: [],
      };

    case 'EQUALS':
      // Handle both string equality and array exact match
      if (filter.value === undefined && (!filter.values || filter.values.length === 0)) {
        return { sql: '', values: [] };
      }
      // For string comparison (single value)
      if (filter.value !== undefined) {
        return {
          sql: `LOWER(${textAccessor}) = LOWER($${startIndex})`,
          values: [String(filter.value)],
        };
      }
      // For array exact match (multiple values) - used by checkbox fields
      // Order-independent comparison: array contains exactly these values, no more, no less
      if (filter.values && filter.values.length > 0) {
        const placeholders = filter.values
          .map((_, idx) => `$${startIndex + idx}`)
          .join(', ');
        return {
          sql: `(
            jsonb_typeof(${jsonAccessor}) = 'array' AND
            jsonb_array_length(${jsonAccessor}) = ${filter.values.length} AND
            NOT EXISTS (
              SELECT 1 FROM unnest(ARRAY[${placeholders}]::text[]) AS expected(val)
              WHERE NOT EXISTS (
                SELECT 1 FROM jsonb_array_elements_text(${jsonAccessor}) elem
                WHERE LOWER(elem) = LOWER(expected.val)
              )
            )
          )`,
          values: filter.values.map((value) => String(value)),
        };
      }
      return { sql: '', values: [] };

    case 'NOT_EQUALS':
      if (filter.value === undefined) return { sql: '', values: [] };
      return {
        // A missing key or JSON null counts as "not equal", as in the in-memory path
        sql: `(${textAccessor} IS NULL OR LOWER(${textAccessor}) != LOWER($${startIndex}))`,
        values: [String(filter.value)],
      };

    case 'CONTAINS':
      if (!filter.value) return { sql: '', values: [] };
      // Handle both string contains (case-insensitive) and array contains
      // For arrays: Check if the value exists in the array
      // For strings: Use ILIKE for case-insensitive substring match
      return {
        sql: `(
          (jsonb_typeof(${jsonAccessor}) = 'array' AND EXISTS (
            SELECT 1 FROM jsonb_array_elements_text(${jsonAccessor}) elem
            WHERE LOWER(elem) = $${startIndex}
          )) OR
          (jsonb_typeof(${jsonAccessor}) = 'string' AND ${textAccessor} ILIKE $${startIndex + 1} ESCAPE '\\') OR
          (jsonb_typeof(${jsonAccessor}) = 'object' AND EXISTS (
            SELECT 1 FROM jsonb_each_text(${jsonAccessor}) AS part(key, val)
            WHERE btrim(val) ILIKE $${startIndex + 1} ESCAPE '\\'
          ))
        )`,
        values: [String(filter.value).toLowerCase(), `%${escapeLike(String(filter.value))}%`],
      };

    case 'NOT_CONTAINS':
      if (!filter.value) return { sql: '', values: [] };
      return {
        sql: `(
          ${jsonAccessor} IS NULL OR
          (jsonb_typeof(${jsonAccessor}) = 'array' AND NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements_text(${jsonAccessor}) elem
            WHERE LOWER(elem) = $${startIndex}
          )) OR
          (jsonb_typeof(${jsonAccessor}) = 'string' AND ${textAccessor} NOT ILIKE $${startIndex + 1} ESCAPE '\\') OR
          (jsonb_typeof(${jsonAccessor}) = 'object' AND NOT EXISTS (
            SELECT 1 FROM jsonb_each_text(${jsonAccessor}) AS part(key, val)
            WHERE btrim(val) ILIKE $${startIndex + 1} ESCAPE '\\'
          ))
        )`,
        values: [String(filter.value).toLowerCase(), `%${escapeLike(String(filter.value))}%`],
      };

    case 'STARTS_WITH':
      if (!filter.value) return { sql: '', values: [] };
      return {
        sql: `${textAccessor} ILIKE $${startIndex} ESCAPE '\\'`,
        values: [`${escapeLike(String(filter.value))}%`],
      };

    case 'ENDS_WITH':
      if (!filter.value) return { sql: '', values: [] };
      return {
        sql: `${textAccessor} ILIKE $${startIndex} ESCAPE '\\'`,
        values: [`%${escapeLike(String(filter.value))}`],
      };

    case 'GREATER_THAN':
      if (filter.value === undefined) return { sql: '', values: [] };
      // Safe numeric cast: validate the value is a number before casting
      return {
        sql: `(
          CASE 
            WHEN ${textAccessor} ~ '${NUMERIC_SQL_REGEX}' 
            THEN (${textAccessor})::numeric > $${startIndex}::numeric
            ELSE FALSE
          END
        )`,
        values: [filter.value],
      };

    case 'GREATER_THAN_OR_EQUAL':
      if (filter.value === undefined) return { sql: '', values: [] };
      return {
        sql: `(
          CASE 
            WHEN ${textAccessor} ~ '${NUMERIC_SQL_REGEX}' 
            THEN (${textAccessor})::numeric >= $${startIndex}::numeric
            ELSE FALSE
          END
        )`,
        values: [filter.value],
      };

    case 'LESS_THAN':
      if (filter.value === undefined) return { sql: '', values: [] };
      // Safe numeric cast: validate the value is a number before casting
      return {
        sql: `(
          CASE 
            WHEN ${textAccessor} ~ '${NUMERIC_SQL_REGEX}' 
            THEN (${textAccessor})::numeric < $${startIndex}::numeric
            ELSE FALSE
          END
        )`,
        values: [filter.value],
      };

    case 'LESS_THAN_OR_EQUAL':
      if (filter.value === undefined) return { sql: '', values: [] };
      return {
        sql: `(
          CASE 
            WHEN ${textAccessor} ~ '${NUMERIC_SQL_REGEX}' 
            THEN (${textAccessor})::numeric <= $${startIndex}::numeric
            ELSE FALSE
          END
        )`,
        values: [filter.value],
      };

    case 'BETWEEN': {
      if (!filter.numberRange) return { sql: '', values: [] };
      const conditions: string[] = [];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const values: any[] = [];
      let idx = startIndex;

      // Safe numeric cast: only process if value matches numeric pattern
      const numericCheck = `${textAccessor} ~ '${NUMERIC_SQL_REGEX}'`;

      if (filter.numberRange.min !== undefined) {
        conditions.push(`(${textAccessor})::numeric >= $${idx}::numeric`);
        values.push(filter.numberRange.min);
        idx++;
      }
      if (filter.numberRange.max !== undefined) {
        conditions.push(`(${textAccessor})::numeric <= $${idx}::numeric`);
        values.push(filter.numberRange.max);
      }

      if (conditions.length === 0) return { sql: '', values: [] };
      return {
        sql: `(
          CASE 
            WHEN ${numericCheck}
            THEN ${conditions.join(' AND ')}
            ELSE FALSE
          END
        )`,
        values,
      };
    }

    case 'IN': {
      if (!filter.values || filter.values.length === 0) return { sql: '', values: [] };
      const loweredValues = filter.values.map((value) => String(value).toLowerCase());
      const placeholders = loweredValues.map((_, idx) => `$${startIndex + idx}`).join(', ');
      return {
        sql: `(
          (jsonb_typeof(${jsonAccessor}) = 'string' AND LOWER(${textAccessor}) = ANY(ARRAY[${placeholders}]::text[])) OR
          (jsonb_typeof(${jsonAccessor}) = 'array' AND EXISTS (
            SELECT 1 FROM jsonb_array_elements_text(${jsonAccessor}) elem
            WHERE LOWER(elem) = ANY(ARRAY[${placeholders}]::text[])
          ))
        )`,
        values: loweredValues,
      };
    }

    case 'NOT_IN': {
      if (!filter.values || filter.values.length === 0) return { sql: '', values: [] };
      const loweredValues = filter.values.map((value) => String(value).toLowerCase());
      const placeholders = loweredValues.map((_, idx) => `$${startIndex + idx}`).join(', ');
      return {
        sql: `(
          ${jsonAccessor} IS NULL OR
          (jsonb_typeof(${jsonAccessor}) = 'string' AND NOT (LOWER(${textAccessor}) = ANY(ARRAY[${placeholders}]::text[]))) OR
          (jsonb_typeof(${jsonAccessor}) = 'array' AND NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements_text(${jsonAccessor}) elem
            WHERE LOWER(elem) = ANY(ARRAY[${placeholders}]::text[])
          ))
        )`,
        values: loweredValues,
      };
    }

    case 'CONTAINS_ALL': {
      if (!filter.values || filter.values.length === 0) return { sql: '', values: [] };
      const loweredValues = filter.values.map((value) => String(value).toLowerCase());
      const placeholders = loweredValues.map((_, idx) => `$${startIndex + idx}`).join(', ');
      return {
        sql: `(
          jsonb_typeof(${jsonAccessor}) = 'array' AND
          NOT EXISTS (
            SELECT 1 FROM unnest(ARRAY[${placeholders}]::text[]) AS expected(val)
            WHERE NOT EXISTS (
              SELECT 1 FROM jsonb_array_elements_text(${jsonAccessor}) elem
              WHERE LOWER(elem) = expected.val
            )
          )
        )`,
        values: loweredValues,
      };
    }

    // Date operators
    // Stored as YYYY-MM-DD string; WHEN isEpoch is a legacy fallback for
    // epoch-ms numeric strings from before the ba4023b5 date-format migration.
    case 'DATE_EQUALS': {
      if (isBlankDateTimeFilter(filter)) return { sql: '', values: [] };
      return {
        sql: `(
          CASE
            WHEN ${textAccessor} ~ '${YMD_SQL_REGEX}'
            THEN DATE((${textAccessor})::timestamp) = DATE($${startIndex}::timestamp)
            WHEN ${textAccessor} ~ '${EPOCH_SQL_REGEX}'
            THEN DATE(to_timestamp((${textAccessor})::bigint / 1000)) = DATE($${startIndex}::timestamp)
            ELSE FALSE
          END
        )`,
        values: [filter.value],
      };
    }

    case 'DATE_BEFORE': {
      if (isBlankDateTimeFilter(filter)) return { sql: '', values: [] };
      return {
        sql: `(
          CASE
            WHEN ${textAccessor} ~ '${YMD_SQL_REGEX}'
            THEN (${textAccessor})::timestamp < $${startIndex}::timestamp
            WHEN ${textAccessor} ~ '${EPOCH_SQL_REGEX}'
            THEN to_timestamp((${textAccessor})::bigint / 1000) < $${startIndex}::timestamp
            ELSE FALSE
          END
        )`,
        values: [filter.value],
      };
    }

    case 'DATE_AFTER': {
      if (isBlankDateTimeFilter(filter)) return { sql: '', values: [] };
      return {
        sql: `(
          CASE
            WHEN ${textAccessor} ~ '${YMD_SQL_REGEX}'
            THEN (${textAccessor})::timestamp > $${startIndex}::timestamp
            WHEN ${textAccessor} ~ '${EPOCH_SQL_REGEX}'
            THEN to_timestamp((${textAccessor})::bigint / 1000) > $${startIndex}::timestamp
            ELSE FALSE
          END
        )`,
        values: [filter.value],
      };
    }

    // Matrix: the filter value is `rowId:columnId`. Row and column go in as bound parameters.
    // A blank value is no filter; a filled-in value that isn't a pair matches nothing (as in memory).
    case 'MATRIX_IS':
    case 'MATRIX_IS_NOT': {
      if (!filter.value || !String(filter.value).trim()) return { sql: '', values: [] };
      const pair = parseMatrixPair(filter.value);
      if (!pair) return NO_MATCH;
      const picked = `${jsonAccessor}->>$${startIndex}::text`;
      return filter.operator === 'MATRIX_IS'
        ? {
            sql: `(jsonb_typeof(${jsonAccessor}) = 'object' AND ${picked} = $${startIndex + 1}::text)`,
            values: [pair.rowId, pair.columnId],
          }
        : {
            sql: `(jsonb_typeof(${jsonAccessor}) IS DISTINCT FROM 'object' OR ${picked} IS DISTINCT FROM $${startIndex + 1}::text)`,
            values: [pair.rowId, pair.columnId],
          };
    }

    // Time of day: stored as zero-padded 24-hour "HH:mm" text, so the clock order is the text order.
    // Anything that isn't that shape (a legacy or hand-edited value) never matches, like the date operators.
    case 'TIME_BEFORE':
    case 'TIME_AFTER': {
      const wanted = normalizeTimeValue(filter.value ?? '');
      // A blank value is no filter (dropped by the caller, as in applyResponseFilters); a filled-in
      // value that isn't a time matches nothing, as in the in-memory path.
      if (!filter.value || !String(filter.value).trim()) return { sql: '', values: [] };
      if (!wanted) return NO_MATCH;
      const comparison = filter.operator === 'TIME_BEFORE' ? '<' : '>';
      return {
        sql: `(${textAccessor} ~ '${TIME_SQL_REGEX}' AND ${textAccessor} ${comparison} $${startIndex}::text)`,
        values: [wanted],
      };
    }

    // Ranking: the stored answer is the options in rank order, so "ranked first" is element 0.
    // A blank value is no filter (dropped by the caller, as in applyResponseFilters).
    case 'RANKED_FIRST': {
      if (filter.value === undefined || filter.value === null || !String(filter.value).trim()) {
        return { sql: '', values: [] };
      }
      return {
        sql: `(jsonb_typeof(${jsonAccessor}) = 'array' AND LOWER(${jsonAccessor}->>0) = LOWER($${startIndex}))`,
        values: [String(filter.value)],
      };
    }

    case 'DATE_BETWEEN': {
      if (!filter.dateRange) return { sql: '', values: [] };
      const ymdConditions: string[] = [];
      const epochConditions: string[] = [];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const dateValues: any[] = [];
      let dateIdx = startIndex;

      const isYMD = `${textAccessor} ~ '${YMD_SQL_REGEX}'`;
      const isEpoch = `${textAccessor} ~ '${EPOCH_SQL_REGEX}'`;

      if (filter.dateRange.from) {
        ymdConditions.push(`(${textAccessor})::timestamp >= $${dateIdx}::timestamp`);
        epochConditions.push(`to_timestamp((${textAccessor})::bigint / 1000) >= $${dateIdx}::timestamp`);
        dateValues.push(filter.dateRange.from);
        dateIdx++;
      }
      if (filter.dateRange.to) {
        ymdConditions.push(`(${textAccessor})::timestamp <= $${dateIdx}::timestamp`);
        epochConditions.push(`to_timestamp((${textAccessor})::bigint / 1000) <= $${dateIdx}::timestamp`);
        dateValues.push(filter.dateRange.to);
      }

      if (ymdConditions.length === 0) return { sql: '', values: [] };
      return {
        sql: `(
          CASE
            WHEN ${isYMD}
            THEN ${ymdConditions.join(' AND ')}
            WHEN ${isEpoch}
            THEN ${epochConditions.join(' AND ')}
            ELSE FALSE
          END
        )`,
        values: dateValues,
      };
    }

    case 'DATE_TODAY': {
      // Stored as YYYY-MM-DD string; legacy fallback for epoch-ms numeric strings
      const isYMD = `${textAccessor} ~ '${YMD_SQL_REGEX}'`;
      const isEpoch = `${textAccessor} ~ '${EPOCH_SQL_REGEX}'`;
      return {
        sql: `(
          CASE
            WHEN ${isYMD}
            THEN (${textAccessor})::date = CURRENT_DATE
            WHEN ${isEpoch}
            THEN DATE(to_timestamp((${textAccessor})::bigint / 1000)) = CURRENT_DATE
            ELSE FALSE
          END
        )`,
        values: [],
      };
    }

    case 'DATE_LAST_N_DAYS': {
      const daysValue = filter.value && filter.value.trim() !== '' ? filter.value : '7';
      const days = parseInt(daysValue, 10);
      if (isNaN(days) || days < 0) {
        return { sql: '', values: [] };
      }

      // Stored as YYYY-MM-DD string; legacy fallback for epoch-ms numeric strings
      const isYMD = `${textAccessor} ~ '${YMD_SQL_REGEX}'`;
      const isEpoch = `${textAccessor} ~ '${EPOCH_SQL_REGEX}'`;
      const sql = `(
          CASE
            WHEN ${isYMD}
            THEN (${textAccessor})::date >= (CURRENT_DATE - $${startIndex}::integer)
              AND (${textAccessor})::date <= CURRENT_DATE
            WHEN ${isEpoch}
            THEN to_timestamp((${textAccessor})::bigint / 1000) >= (CURRENT_DATE - $${startIndex}::integer)
              AND to_timestamp((${textAccessor})::bigint / 1000) <= NOW()
            ELSE FALSE
          END
        )`;

      return {
        sql,
        values: [days],
      };
    }

    default:
      return { sql: '', values: [] };
  }
}
