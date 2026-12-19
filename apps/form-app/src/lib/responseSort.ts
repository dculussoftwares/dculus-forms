// Maps a ServerDataTable column id to the `sortBy` value getResponsesByFormId
// actually understands (apps/backend/src/services/responseService.ts's
// `allowedSortFields`/`isFormFieldSort`/`isGradeSort`). Native Quiz (epic
// #289, Story 11): the Score column's id is 'score' (createResponsesColumns.tsx),
// but the backend sorts it via the joined ResponseGrade row's `percentage`.
const COLUMN_ID_TO_SORT_BY: Record<string, string> = {
  score: 'grade.percentage',
};
const SORT_BY_TO_COLUMN_ID: Record<string, string> = Object.fromEntries(
  Object.entries(COLUMN_ID_TO_SORT_BY).map(([columnId, sortByValue]) => [sortByValue, columnId])
);

// Form-field columns are 'field-<fieldId>' in the table; the backend sorts a form field by
// 'data.<fieldId>' (numbers numerically, dates chronologically, text locale-aware, empty last).
const FIELD_COLUMN_PREFIX = 'field-';
const FIELD_SORT_PREFIX = 'data.';

export function columnIdToSortBy(columnId: string): string {
  if (COLUMN_ID_TO_SORT_BY[columnId]) return COLUMN_ID_TO_SORT_BY[columnId];
  if (columnId.startsWith(FIELD_COLUMN_PREFIX)) {
    return FIELD_SORT_PREFIX + columnId.slice(FIELD_COLUMN_PREFIX.length);
  }
  return columnId;
}

export function sortByToColumnId(sortBy: string): string {
  if (SORT_BY_TO_COLUMN_ID[sortBy]) return SORT_BY_TO_COLUMN_ID[sortBy];
  if (sortBy.startsWith(FIELD_SORT_PREFIX)) {
    return FIELD_COLUMN_PREFIX + sortBy.slice(FIELD_SORT_PREFIX.length);
  }
  return sortBy;
}
