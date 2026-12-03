import { describe, it, expect } from 'vitest';
import { FieldType } from '@dculus/types';
import { processRankingFieldAnalytics } from '../rankingFieldAnalytics.js';
import type { FieldResponse } from '../types.js';

const responses = (...values: unknown[]): FieldResponse[] =>
  values.map((value, i) => ({
    value,
    submittedAt: new Date('2024-01-01T10:00:00Z'),
    responseId: `r${i}`,
  }));

describe('fieldAnalytics/rankingFieldAnalytics', () => {
  it('reports average rank, first-place counts and position counts, best first', () => {
    const result = processRankingFieldAnalytics(
      responses(['A', 'B', 'C'], ['A', 'C', 'B'], ['B', 'A', 'C']),
      'f1',
      'Rank',
      6
    );

    expect(result.fieldType).toBe(FieldType.RANKING_FIELD);
    expect(result.totalResponses).toBe(3);
    expect(result.responseRate).toBe(50);
    expect(result.positions).toBe(3);
    expect(result.options.map((o) => o.option)).toEqual(['A', 'B', 'C']);

    const [a, b, c] = result.options;
    expect(a.averageRank).toBeCloseTo(4 / 3);
    expect(a.firstPlaceCount).toBe(2);
    expect(a.firstPlacePercentage).toBeCloseTo((2 / 3) * 100);
    expect(a.positionCounts).toEqual([2, 1, 0]);
    expect(b.averageRank).toBeCloseTo(2);
    expect(b.positionCounts).toEqual([1, 1, 1]);
    expect(c.averageRank).toBeCloseTo(8 / 3);
    expect(result.topOption).toBe('A');
  });

  it('ignores blank, partial-shaped and mistyped answers', () => {
    const result = processRankingFieldAnalytics(
      responses(['A', 'B'], [], '', null, undefined, 'A,B', ['A', 3], { 0: 'A' }),
      'f1',
      'Rank',
      8
    );

    expect(result.totalResponses).toBe(1);
    expect(result.options.map((o) => [o.option, o.averageRank])).toEqual([
      ['A', 1],
      ['B', 2],
    ]);
  });

  it('is empty and safe with no answers', () => {
    const result = processRankingFieldAnalytics([], 'f1', 'Rank', 0);

    expect(result.totalResponses).toBe(0);
    expect(result.responseRate).toBe(0);
    expect(result.positions).toBe(0);
    expect(result.options).toEqual([]);
    expect(result.topOption).toBe('');
  });

  it('breaks ties by first-place votes then name so the order is stable', () => {
    const result = processRankingFieldAnalytics(responses(['B', 'A'], ['A', 'B']), 'f1', 'Rank', 2);

    expect(result.options.map((o) => o.option)).toEqual(['A', 'B']);
    expect(result.options[0].averageRank).toBe(result.options[1].averageRank);
  });
});
