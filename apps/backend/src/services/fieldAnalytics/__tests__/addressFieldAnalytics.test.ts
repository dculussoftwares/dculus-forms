import { describe, it, expect } from 'vitest';
import { FieldType } from '@dculus/types';
import { processAddressFieldAnalytics } from '../addressFieldAnalytics.js';
import type { FieldResponse } from '../types.js';

const responses = (...values: unknown[]): FieldResponse[] =>
  values.map((value, i) => ({
    value,
    submittedAt: new Date('2024-01-01T10:00:00Z'),
    responseId: `r${i}`,
  }));

describe('fieldAnalytics/addressFieldAnalytics', () => {
  it('counts by country, case-insensitively, under the first spelling seen', () => {
    const result = processAddressFieldAnalytics(
      responses({ city: 'Chennai', country: 'India' }, { country: 'india ' }, { country: 'France' }),
      'f1',
      'Home',
      6
    );

    expect(result.fieldType).toBe(FieldType.ADDRESS_FIELD);
    expect(result.totalResponses).toBe(3);
    expect(result.options.map((o) => [o.option, o.count])).toEqual([
      ['India', 2],
      ['France', 1],
    ]);
    expect(result.topOption).toBe('India');
  });

  it('falls back to the city, then the state, when no one gave a country', () => {
    const byCity = processAddressFieldAnalytics(
      responses({ city: 'Chennai', state: 'TN' }, { city: 'Madurai' }),
      'f1',
      'Home',
      2
    );
    expect(byCity.options.map((o) => o.option).sort()).toEqual(['Chennai', 'Madurai']);

    const byState = processAddressFieldAnalytics(responses({ state: 'TN' }, { state: 'tn' }), 'f1', 'Home', 2);
    expect(byState.options.map((o) => [o.option, o.count])).toEqual([['TN', 2]]);
  });

  it('is safe with blank answers, non-objects and no answers at all', () => {
    const result = processAddressFieldAnalytics(responses('', null, 'text', ['x'], { line1: ' ' }), 'f1', 'Home', 5);
    expect(result.options).toEqual([]);
    expect(result.totalResponses).toBe(0);

    const empty = processAddressFieldAnalytics([], 'f1', 'Home', 0);
    expect(empty.totalResponses).toBe(0);
    expect(empty.options).toEqual([]);
  });

  it('counts answered addresses missing the grouping part under Unknown', () => {
    const result = processAddressFieldAnalytics(
      responses({ city: 'Chennai' }, { country: 'India' }, { line1: '1 Main St' }, { line1: '' }),
      'f1',
      'Home',
      4
    );
    expect(result.totalResponses).toBe(3);
    expect(result.responseRate).toBe(75);
    expect(result.options.map((o) => [o.option, o.count])).toEqual([
      ['Unknown', 2],
      ['India', 1],
    ]);

    const streetOnly = processAddressFieldAnalytics(responses({ line1: '1 Main St' }), 'f1', 'Home', 1);
    expect(streetOnly.totalResponses).toBe(1);
  });
});
