import { describe, it, expect } from 'vitest';
import { FieldType } from '@dculus/types';
import { processYesNoFieldAnalytics } from '../yesNoFieldAnalytics.js';
import type { FieldResponse } from '../types.js';

const responses = (...values: unknown[]): FieldResponse[] =>
  values.map((value, i) => ({
    value,
    submittedAt: new Date('2024-01-01T10:00:00Z'),
    responseId: `r${i}`,
  }));

describe('fieldAnalytics/yesNoFieldAnalytics', () => {
  it('counts yes and no under Yes / No by default', () => {
    const result = processYesNoFieldAnalytics(responses('yes', 'yes', 'no'), 'f1', 'Consent', 6);

    expect(result.fieldType).toBe(FieldType.YES_NO_FIELD);
    expect(result.totalResponses).toBe(3);
    expect(result.responseRate).toBe(50);
    expect(result.options.map((o) => [o.option, o.count])).toEqual([
      ['Yes', 2],
      ['No', 1],
    ]);
    expect(result.topOption).toBe('Yes');
  });

  it('reports under the field own labels, and a rename never splits the stored keys', () => {
    const result = processYesNoFieldAnalytics(responses('no', 'no', 'yes'), 'f1', 'Q', 3, {
      yesLabel: 'Agree',
      noLabel: 'Disagree',
    });
    expect(result.options.map((o) => [o.option, o.count])).toEqual([
      ['Disagree', 2],
      ['Agree', 1],
    ]);
  });

  it('keeps yes and no apart when both buttons share one label', () => {
    const result = processYesNoFieldAnalytics(responses('yes', 'no', 'no'), 'f1', 'Q', 3, {
      yesLabel: 'OK',
      noLabel: 'OK',
    });
    expect(result.options.map((o) => [o.option, o.count])).toEqual([
      ['OK', 2],
      ['OK', 1],
    ]);
    expect(result.trend[0].options).toHaveLength(2);
  });

  it('ignores blank answers and anything that is not a stored key', () => {
    const result = processYesNoFieldAnalytics(responses('', null, true, 'Yes', 'maybe', 'no'), 'f1', 'Q', 6);
    expect(result.totalResponses).toBe(1);
    expect(result.options.map((o) => o.option)).toEqual(['No']);
  });
});
