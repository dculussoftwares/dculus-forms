/**
 * Matrix Field Analytics Processor
 *
 * A matrix answer is `{ rowId: columnId }`. Analytics reports, per row, how many respondents
 * picked each column (percentages are of the respondents who answered that row), plus the
 * average scale position (1 = first column) so a Likert row reads as one number. Rows and
 * columns come from the field's own ids, so renamed labels never split the counts; answers for
 * a row or column that has since been removed are ignored.
 */

import { FieldType, normalizeMatrixConfig } from '@dculus/types';
import { FieldResponse, FieldAnalyticsBase, MatrixFieldAnalytics, MatrixFieldConfig } from './types.js';

const round1 = (value: number) => Math.round(value * 10) / 10;
const round2 = (value: number) => Math.round(value * 100) / 100;

export const processMatrixFieldAnalytics = (
  fieldResponses: FieldResponse[],
  fieldId: string,
  fieldLabel: string,
  totalFormResponses: number,
  config?: MatrixFieldConfig
): FieldAnalyticsBase & MatrixFieldAnalytics => {
  const { rows, columns } = normalizeMatrixConfig(config ?? {});
  const columnIndex = new Map(columns.map((column, index) => [column.id, index]));

  const counts = new Map<string, number[]>(rows.map((row) => [row.id, columns.map(() => 0)]));
  let totalResponses = 0;
  for (const response of fieldResponses) {
    const raw = response.value;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    let answeredAny = false;
    for (const row of rows) {
      const picked = (raw as Record<string, unknown>)[row.id];
      const index = typeof picked === 'string' ? columnIndex.get(picked) : undefined;
      if (index === undefined) continue;
      counts.get(row.id)![index] += 1;
      answeredAny = true;
    }
    if (answeredAny) totalResponses += 1;
  }

  const rowAnalytics = rows.map((row) => {
    const rowCounts = counts.get(row.id)!;
    const answered = rowCounts.reduce((sum, n) => sum + n, 0);
    const weighted = rowCounts.reduce((sum, n, index) => sum + n * (index + 1), 0);
    return {
      rowId: row.id,
      label: row.label,
      answered,
      average: answered > 0 ? round2(weighted / answered) : null,
      distribution: columns.map((column, index) => ({
        columnId: column.id,
        label: column.label,
        count: rowCounts[index],
        percentage: answered > 0 ? round1((rowCounts[index] / answered) * 100) : 0,
      })),
    };
  });

  return {
    fieldId,
    fieldType: FieldType.MATRIX_FIELD,
    fieldLabel,
    totalResponses,
    responseRate: totalFormResponses > 0 ? (totalResponses / totalFormResponses) * 100 : 0,
    lastUpdated: new Date(),
    columns: columns.map((column) => ({ id: column.id, label: column.label })),
    rows: rowAnalytics,
  };
};
