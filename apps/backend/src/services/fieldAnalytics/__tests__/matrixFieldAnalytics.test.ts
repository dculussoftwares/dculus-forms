import { describe, it, expect } from 'vitest';
import { FieldType } from '@dculus/types';
import { processMatrixFieldAnalytics } from '../matrixFieldAnalytics.js';
import type { FieldResponse } from '../types.js';

const responses = (...values: unknown[]): FieldResponse[] =>
  values.map((value, i) => ({
    value,
    submittedAt: new Date('2024-01-01T10:00:00Z'),
    responseId: `r${i}`,
  }));

const config = {
  rows: [
    { id: 'r1', label: 'Service' },
    { id: 'r2', label: 'Price' },
  ],
  columns: [
    { id: 'c1', label: 'Poor' },
    { id: 'c2', label: 'Fair' },
    { id: 'c3', label: 'Great' },
  ],
};

describe('fieldAnalytics/matrixFieldAnalytics', () => {
  it('counts the picked column per row, with percentages of that row\'s respondents', () => {
    const result = processMatrixFieldAnalytics(
      responses({ r1: 'c3', r2: 'c1' }, { r1: 'c3' }, { r1: 'c1', r2: 'c1' }),
      'm',
      'Rate',
      4,
      config
    );

    expect(result.fieldType).toBe(FieldType.MATRIX_FIELD);
    expect(result.totalResponses).toBe(3);
    expect(result.responseRate).toBe(75);
    const service = result.rows.find((r) => r.rowId === 'r1')!;
    expect(service.answered).toBe(3);
    expect(service.distribution.map((d) => [d.columnId, d.count])).toEqual([
      ['c1', 1],
      ['c2', 0],
      ['c3', 2],
    ]);
    expect(service.distribution[2].percentage).toBeCloseTo(66.7, 1);
    // average scale position: (1 + 3 + 3) / 3
    expect(service.average).toBeCloseTo(2.33, 2);
    const price = result.rows.find((r) => r.rowId === 'r2')!;
    expect(price.answered).toBe(2);
  });

  it('ignores blank, malformed and stale answers instead of throwing', () => {
    const result = processMatrixFieldAnalytics(
      responses({}, '', null, ['c1'], { r1: 'gone', rX: 'c1' }, { r2: 'c2' }),
      'm',
      'Rate',
      6,
      config
    );
    expect(result.totalResponses).toBe(1);
    expect(result.rows.find((r) => r.rowId === 'r1')!.answered).toBe(0);
    expect(result.rows.find((r) => r.rowId === 'r1')!.average ?? null).toBeNull();
    expect(result.rows.find((r) => r.rowId === 'r2')!.answered).toBe(1);
  });

  it('reports under the current labels, so a rename never splits the counts', () => {
    const renamed = { ...config, rows: [{ id: 'r1', label: 'Quality of service' }, config.rows[1]] };
    const result = processMatrixFieldAnalytics(responses({ r1: 'c2' }), 'm', 'Rate', 1, renamed);
    expect(result.rows[0].label).toBe('Quality of service');
    expect(result.rows[0].answered).toBe(1);
  });

  it('returns empty rows when there is no config', () => {
    const result = processMatrixFieldAnalytics(responses({ r1: 'c1' }), 'm', 'Rate', 1);
    expect(result.rows).toEqual([]);
    expect(result.totalResponses).toBe(0);
  });
});
