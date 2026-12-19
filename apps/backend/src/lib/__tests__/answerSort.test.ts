import { describe, it, expect } from 'vitest';
import { compareAnswerValues } from '../answerSort.js';

const sortAnswers = (values: unknown[], order: 'asc' | 'desc') =>
  [...values].sort((a, b) => compareAnswerValues(a, b, order));

describe('compareAnswerValues', () => {
  it('sorts numbers numerically, not as text', () => {
    expect(sortAnswers([1500, 250, 99999, 1500, 75], 'asc')).toEqual([75, 250, 1500, 1500, 99999]);
    expect(sortAnswers(['100', '9', '25'], 'asc')).toEqual(['9', '25', '100']);
    expect(sortAnswers([1500, 250, 99999], 'desc')).toEqual([99999, 1500, 250]);
  });

  it('sorts ISO dates chronologically', () => {
    expect(sortAnswers(['2026-12-24', '2026-12-03', '2026-12-17'], 'asc')).toEqual([
      '2026-12-03',
      '2026-12-17',
      '2026-12-24',
    ]);
  });

  it('sorts text locale-aware and case-insensitively', () => {
    expect(sortAnswers(['banana', 'Apple', 'cherry', 'apple2'], 'asc')).toEqual([
      'Apple',
      'apple2',
      'banana',
      'cherry',
    ]);
    expect(sortAnswers(['item 10', 'item 2'], 'asc')).toEqual(['item 2', 'item 10']);
  });

  it('keeps empty answers last in both directions', () => {
    const values = [null, 'b', '', 'a', undefined, []];
    expect(sortAnswers(values, 'asc').slice(0, 2)).toEqual(['a', 'b']);
    expect(sortAnswers(values, 'desc').slice(0, 2)).toEqual(['b', 'a']);
  });

  it('treats equal answers as ties', () => {
    expect(compareAnswerValues('x', 'X', 'asc')).toBe(0);
    expect(compareAnswerValues(null, '', 'desc')).toBe(0);
  });
});
