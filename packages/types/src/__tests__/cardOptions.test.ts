import { describe, it, expect } from 'vitest';
import { sanitizeCardOptions, resolveCardOptions } from '../index';

describe('sanitizeCardOptions', () => {
  it('returns undefined for non-objects and empty results', () => {
    for (const input of [undefined, null, 'x', 4, [], {}, { foo: 1 }, { autoAdvance: 'yes' }]) {
      expect(sanitizeCardOptions(input)).toBeUndefined();
    }
  });

  it('keeps valid keys and drops unknown or wrong-typed ones', () => {
    expect(
      sanitizeCardOptions({
        autoAdvance: false,
        showQuestionNumbers: 'no',
        progressStyle: 'fraction',
        showQuestionList: true,
        extra: true,
      })
    ).toEqual({ autoAdvance: false, progressStyle: 'fraction', showQuestionList: true });
  });

  it('keeps a valid presentation and rejects unknown ones', () => {
    expect(sanitizeCardOptions({ presentation: 'fullscreen' })).toEqual({ presentation: 'fullscreen' });
    expect(sanitizeCardOptions({ presentation: 'card' })).toEqual({ presentation: 'card' });
    expect(sanitizeCardOptions({ presentation: 'poster' })).toBeUndefined();
  });

  it('rejects unknown progress styles', () => {
    expect(sanitizeCardOptions({ progressStyle: 'ring' })).toBeUndefined();
  });
});

describe('resolveCardOptions', () => {
  const defaults = { autoAdvance: true, showQuestionNumbers: true, progressStyle: 'bar', showQuestionList: false, presentation: 'fullscreen' };

  it('fills defaults when absent or garbage', () => {
    expect(resolveCardOptions(undefined)).toEqual(defaults);
    expect(resolveCardOptions({})).toEqual(defaults);
    expect(resolveCardOptions({ cards: 'junk' })).toEqual(defaults);
  });

  it('overrides only the given keys', () => {
    expect(resolveCardOptions({ cards: { autoAdvance: false } })).toEqual({
      ...defaults,
      autoAdvance: false,
    });
    expect(resolveCardOptions({ cards: { showQuestionNumbers: false, progressStyle: 'none' } })).toEqual({
      autoAdvance: true,
      showQuestionNumbers: false,
      progressStyle: 'none',
      showQuestionList: false,
      presentation: 'fullscreen',
    });
  });

  it('defaults showQuestionList to false and honours true', () => {
    expect(resolveCardOptions({}).showQuestionList).toBe(false);
    expect(resolveCardOptions({ cards: { showQuestionList: true } }).showQuestionList).toBe(true);
    expect(resolveCardOptions({ cards: { showQuestionList: 'yes' } }).showQuestionList).toBe(false);
  });

  it('is always full screen, whatever is stored', () => {
    for (const presentation of [undefined, 'card', 'fullscreen', 'poster']) {
      expect(resolveCardOptions({ cards: { presentation } }).presentation).toBe('fullscreen');
    }
  });
});
