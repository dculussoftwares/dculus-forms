import { describe, it, expect } from 'vitest';
import { FieldType } from '@dculus/types';
import { processTimeFieldAnalytics } from '../timeFieldAnalytics.js';
import type { FieldResponse } from '../types.js';

const responses = (...values: unknown[]): FieldResponse[] =>
  values.map((value, i) => ({
    value,
    submittedAt: new Date('2024-01-01T10:00:00Z'),
    responseId: `r${i}`,
  }));

describe('fieldAnalytics/timeFieldAnalytics', () => {
  it('groups answers into hourly buckets in the selection shape', () => {
    const result = processTimeFieldAnalytics(responses('09:05', '09:59', '14:30', '09:00'), 'f1', 'Pick up', 8);

    expect(result.fieldType).toBe(FieldType.TIME_FIELD);
    expect(result.fieldLabel).toBe('Pick up');
    expect(result.totalResponses).toBe(4);
    expect(result.responseRate).toBe(50);
    expect(result.options.map((o) => [o.option, o.count])).toEqual([
      ['09:00–09:59', 3],
      ['14:00–14:59', 1],
    ]);
    expect(result.topOption).toBe('09:00–09:59');
  });

  it('lists buckets in clock order, not by count', () => {
    const result = processTimeFieldAnalytics(responses('22:10', '22:20', '07:00'), 'f1', 'T', 3);
    expect(result.options.map((o) => o.option)).toEqual(['07:00–07:59', '22:00–22:59']);
    // The most common bucket is still reported as the top option
    expect(result.topOption).toBe('22:00–22:59');
  });

  it('leaves out blank and malformed answers', () => {
    const result = processTimeFieldAnalytics(responses('', null, undefined, '9:30', 'noon', '10:15'), 'f1', 'T', 6);
    expect(result.totalResponses).toBe(1);
    expect(result.options).toEqual([{ option: '10:00–10:59', count: 1, percentage: 100 }]);
  });

  it('handles no answers', () => {
    const result = processTimeFieldAnalytics([], 'f1', 'T', 0);
    expect(result.totalResponses).toBe(0);
    expect(result.options).toEqual([]);
    expect(result.responseRate).toBe(0);
  });
});
