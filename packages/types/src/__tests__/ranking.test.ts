import { describe, it, expect } from 'vitest';
import {
  FieldType,
  FillableFormFieldValidation,
  RANKING_MAX_OPTIONS,
  RankingField,
  buildAnswerKeyGrading,
  deserializeFormField,
  evaluateConditions,
  formatRankingValue,
  getFieldValidationSchema,
  getRankedFirst,
  isCompleteRanking,
  isGradableFieldType,
  normalizeRankingOptions,
  normalizeRankingValue,
  serializeFormField,
  type ConditionalRule,
} from '../index';

const make = (options: string[] = ['A', 'B', 'C']) =>
  new RankingField('r1', 'Rank these', '', '', '', new FillableFormFieldValidation(false), options);

describe('ranking helpers', () => {
  it('normalizes options to non-blank strings, capped', () => {
    expect(normalizeRankingOptions(['A', ' ', 'B', 3, null])).toEqual(['A', 'B']);
    expect(normalizeRankingOptions('A')).toEqual([]);
    expect(normalizeRankingOptions(Array.from({ length: 40 }, (_, i) => `o${i}`))).toHaveLength(RANKING_MAX_OPTIONS);
  });

  it('accepts only a complete ranking of the options, in any order', () => {
    const options = ['A', 'B', 'C'];
    expect(isCompleteRanking(['C', 'A', 'B'], options)).toBe(true);
    expect(isCompleteRanking(['A', 'B'], options)).toBe(false);
    expect(isCompleteRanking(['A', 'B', 'B'], options)).toBe(false);
    expect(isCompleteRanking(['A', 'B', 'C', 'D'], options)).toBe(false);
    expect(isCompleteRanking(['A', 'B', 'X'], options)).toBe(false);
    expect(isCompleteRanking(['A', 'B', 3], options)).toBe(false);
    expect(isCompleteRanking('A,B,C', options)).toBe(false);
    expect(isCompleteRanking([], [])).toBe(false);
  });

  it('compares as a multiset so equal options still work', () => {
    expect(isCompleteRanking(['A', 'A', 'B'], ['A', 'B', 'A'])).toBe(true);
    expect(isCompleteRanking(['A', 'B', 'B'], ['A', 'B', 'A'])).toBe(false);
  });

  it('treats a stale ranking as unranked', () => {
    expect(normalizeRankingValue(['B', 'A'], ['A', 'B'])).toEqual(['B', 'A']);
    expect(normalizeRankingValue(['B', 'A'], ['A', 'B', 'C'])).toEqual([]);
    expect(normalizeRankingValue('x', ['A', 'B'])).toEqual([]);
  });

  it('reads the top choice and formats one line', () => {
    expect(getRankedFirst(['B', 'A'])).toBe('B');
    expect(getRankedFirst([])).toBe('');
    expect(getRankedFirst('B')).toBe('');
    expect(formatRankingValue(['B', 'A', 'C'])).toBe('B > A > C');
    expect(formatRankingValue('')).toBe('');
  });
});

describe('RankingField', () => {
  it('is a ranking_field with options and no placeholder or default', () => {
    const f = make();
    expect(f.type).toBe(FieldType.RANKING_FIELD);
    expect(f.options).toEqual(['A', 'B', 'C']);
    expect(f.placeholder).toBe('');
    expect(f.defaultValue).toBe('');
  });

  it('repairs bad options in the constructor instead of throwing', () => {
    expect(new RankingField('r', 'q', '', '', '', new FillableFormFieldValidation(false), 'oops' as any).options).toEqual([]);
  });

  it('round-trips through serialize and deserialize', () => {
    const data = serializeFormField(make(['X', 'Y']));
    const back = deserializeFormField({ ...data, validation: { required: true } }) as RankingField;
    expect(back).toBeInstanceOf(RankingField);
    expect(back.options).toEqual(['X', 'Y']);
    expect(back.validation.required).toBe(true);
  });

  it('is not gradable', () => {
    expect(isGradableFieldType(FieldType.RANKING_FIELD)).toBe(false);
    expect(buildAnswerKeyGrading(FieldType.RANKING_FIELD, ['A'])).toBeUndefined();
  });
});

describe('ranking settings schema', () => {
  const schema = getFieldValidationSchema(FieldType.RANKING_FIELD);

  it('accepts 2 to 20 distinct options', () => {
    expect(schema.safeParse({ label: 'Q', options: ['A', 'B'] }).success).toBe(true);
    expect(
      schema.safeParse({ label: 'Q', options: Array.from({ length: 20 }, (_, i) => `o${i}`) }).success
    ).toBe(true);
  });

  it('rejects too few, too many, blank and duplicate options', () => {
    expect(schema.safeParse({ label: 'Q', options: ['A'] }).success).toBe(false);
    expect(schema.safeParse({ label: 'Q', options: Array.from({ length: 21 }, (_, i) => `o${i}`) }).success).toBe(false);
    expect(schema.safeParse({ label: 'Q', options: ['A', ''] }).success).toBe(false);
    expect(schema.safeParse({ label: 'Q', options: ['A', 'A'] }).success).toBe(false);
  });

  it('requires a label', () => {
    expect(schema.safeParse({ label: '', options: ['A', 'B'] }).success).toBe(false);
  });
});

describe('ranking as a condition trigger', () => {
  const trigger = make();
  const target = make();
  Object.assign(target, { id: 't' });
  const schema = { pages: [{ id: 'p1', title: 'P', order: 0, fields: [trigger, target] }] };
  const rule = (operator: ConditionalRule['terms'][number]['operator'], value?: string): ConditionalRule[] => [
    {
      id: 'c1',
      enabled: true,
      combinator: 'all',
      terms: [{ fieldId: 'r1', operator, value }],
      actions: [{ type: 'showField', fieldIds: ['t'] }],
    },
  ];
  const shown = (rules: ConditionalRule[], answer: unknown) =>
    !evaluateConditions(rules, { p1: { r1: answer } }, schema).hiddenFieldIds.has('t');

  it('compares the top-ranked option', () => {
    expect(shown(rule('equals', 'B'), ['B', 'A', 'C'])).toBe(true);
    expect(shown(rule('equals', 'B'), ['A', 'B', 'C'])).toBe(false);
    expect(shown(rule('notEquals', 'B'), ['A', 'B', 'C'])).toBe(true);
  });

  it('knows whether it was ranked at all', () => {
    expect(shown(rule('isFilled'), ['A', 'B', 'C'])).toBe(true);
    expect(shown(rule('isFilled'), [])).toBe(false);
    expect(shown(rule('isEmpty'), [])).toBe(true);
  });
});
