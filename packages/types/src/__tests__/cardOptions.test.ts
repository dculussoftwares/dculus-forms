import { describe, it, expect } from 'vitest';
import { sanitizeCardOptions, resolveCardOptions, formLayoutValidationSchema } from '../index';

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
  const defaults = { autoAdvance: true, showQuestionNumbers: true, progressStyle: 'bar', showQuestionList: false, presentation: 'card' };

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
      presentation: 'card',
    });
  });

  it('defaults showQuestionList to false and honours true', () => {
    expect(resolveCardOptions({}).showQuestionList).toBe(false);
    expect(resolveCardOptions({ cards: { showQuestionList: true } }).showQuestionList).toBe(true);
    expect(resolveCardOptions({ cards: { showQuestionList: 'yes' } }).showQuestionList).toBe(false);
  });

  it('resolves presentation, defaulting to card', () => {
    expect(resolveCardOptions({ cards: { presentation: 'fullscreen' } }).presentation).toBe('fullscreen');
    expect(resolveCardOptions({ cards: { presentation: 'poster' } }).presentation).toBe('card');
  });
});

describe('formLayoutValidationSchema cards', () => {
  const base = {
    theme: 'light',
    textColor: '#000000',
    spacing: 'normal',
    code: 'L1',
    content: '',
    thankYouContent: '',
    customBackGroundColor: '#ffffff',
    backgroundImageKey: '',
    pageMode: 'cards',
  };

  it('accepts valid and absent card options, rejects invalid ones', () => {
    expect(formLayoutValidationSchema.safeParse(base).success).toBe(true);
    expect(
      formLayoutValidationSchema.safeParse({ ...base, cards: { autoAdvance: false, progressStyle: 'none' } }).success
    ).toBe(true);
    expect(formLayoutValidationSchema.safeParse({ ...base, cards: { progressStyle: 'ring' } }).success).toBe(false);
  });
});
