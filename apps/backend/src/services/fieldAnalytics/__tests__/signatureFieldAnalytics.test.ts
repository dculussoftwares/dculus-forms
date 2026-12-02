import { describe, it, expect } from 'vitest';
import { FieldType } from '@dculus/types';
import { processSignatureFieldAnalytics, SIGNED_LABEL, NOT_SIGNED_LABEL } from '../signatureFieldAnalytics.js';
import type { FieldResponse } from '../types.js';

const key = 'files/form-response/f1/1712345678901-11111111-1111-1111-1111-111111111111-signature.png';
const responses = (...values: unknown[]): FieldResponse[] =>
  values.map((value, i) => ({
    value,
    submittedAt: new Date('2024-01-01T10:00:00Z'),
    responseId: `r${i}`,
  }));

describe('fieldAnalytics/signatureFieldAnalytics', () => {
  it('splits the form responses into signed and not signed', () => {
    const result = processSignatureFieldAnalytics(responses([key], [key], []), 'sig', 'Sign', 5);

    expect(result.fieldType).toBe(FieldType.SIGNATURE_FIELD);
    expect(result.options.map((o) => [o.option, o.count])).toEqual([
      [SIGNED_LABEL, 2],
      [NOT_SIGNED_LABEL, 3],
    ]);
    expect(result.options[0].percentage).toBeCloseTo(40, 5);
  });

  it('does not count anything that is not a single png key as signed', () => {
    const result = processSignatureFieldAnalytics(responses('x', ['a.exe'], [key, key], null), 'sig', 'Sign', 4);
    expect(result.options.map((o) => [o.option, o.count])).toEqual([[NOT_SIGNED_LABEL, 4]]);
  });

  it('handles a form with no responses', () => {
    const result = processSignatureFieldAnalytics([], 'sig', 'Sign', 0);
    expect(result.options).toEqual([]);
  });
});
