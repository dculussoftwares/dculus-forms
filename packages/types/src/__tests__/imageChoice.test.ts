import { describe, it, expect } from 'vitest';
import {
  FieldType,
  FillableFormFieldValidation,
  ImageChoiceField,
  buildAnswerKeyGrading,
  coercePrefillValue,
  deserializeFormField,
  evaluateConditions,
  getFieldValidationSchema,
  isGradableFieldType,
  isImageChoiceAnswer,
  normalizeImageChoiceOptions,
  normalizeOptionImageUrl,
  readImageChoiceAnswer,
  serializeFormField,
  type ConditionalRule,
} from '../index';
import { clampSinglePickGrading } from '../quiz';

const IMG = 'https://cdn.example.com/a.png';

describe('image choice helpers', () => {
  it('accepts only absolute http(s) image addresses', () => {
    expect(normalizeOptionImageUrl(IMG)).toBe(IMG);
    expect(normalizeOptionImageUrl('http://x.test/a.png')).toBe('http://x.test/a.png');
    for (const bad of ['javascript:alert(1)', 'data:image/png;base64,AAA', '/relative.png', '', '  ', null, 3]) {
      expect(normalizeOptionImageUrl(bad)).toBe('');
    }
  });

  it('keeps the two arrays the same length', () => {
    expect(normalizeImageChoiceOptions(['a', 'b', 'c'], [IMG])).toEqual({
      options: ['a', 'b', 'c'],
      optionImages: [IMG, '', ''],
    });
    expect(normalizeImageChoiceOptions(['a', 3, 'b'], [IMG, 'javascript:x', IMG])).toEqual({
      options: ['a', 'b'],
      optionImages: [IMG, IMG],
    });
    expect(normalizeImageChoiceOptions(undefined, 'nope')).toEqual({ options: [], optionImages: [] });
  });

  it('validates a stored answer against the options and the multiple flag', () => {
    const single = { options: ['a', 'b', 'c'], multiple: false };
    const multi = { options: ['a', 'b', 'c'], multiple: true };
    expect(isImageChoiceAnswer(['a'], single)).toBe(true);
    expect(isImageChoiceAnswer(['a', 'b'], single)).toBe(false);
    expect(isImageChoiceAnswer(['a', 'b'], multi)).toBe(true);
    expect(isImageChoiceAnswer(['a', 'a'], multi)).toBe(false);
    expect(isImageChoiceAnswer(['z'], multi)).toBe(false);
    expect(isImageChoiceAnswer('a', multi)).toBe(false);
    expect(isImageChoiceAnswer([1], multi)).toBe(false);
  });

  it('reads an answer back as labels', () => {
    expect(readImageChoiceAnswer(['a', 'b'])).toEqual(['a', 'b']);
    expect(readImageChoiceAnswer('a')).toEqual(['a']);
    expect(readImageChoiceAnswer('')).toEqual([]);
    expect(readImageChoiceAnswer(5)).toEqual([]);
  });
});

describe('ImageChoiceField', () => {
  const make = (multiple: unknown = false) =>
    new ImageChoiceField('i1', 'Pick', '', '', '', new FillableFormFieldValidation(true), ['A', 'B'], [IMG, ''], multiple);

  it('is an image_choice_field with aligned arrays and no default', () => {
    const f = make();
    expect(f.type).toBe(FieldType.IMAGE_CHOICE_FIELD);
    expect(f.options).toEqual(['A', 'B']);
    expect(f.optionImages).toEqual([IMG, '']);
    expect(f.multiple).toBe(false);
    expect(f.defaultValue).toBe('');
  });

  it('survives corrupt config without throwing', () => {
    const f = new ImageChoiceField('i1', 'Pick', '', '', '', new FillableFormFieldValidation(false), 'oops', 7, 'yes');
    expect(f.options).toEqual([]);
    expect(f.optionImages).toEqual([]);
    expect(f.multiple).toBe(false);
  });

  it('round-trips options, images, multiple and grading', () => {
    const data = {
      ...serializeFormField(make(true)),
      grading: { mode: 'set', pointValue: 1, acceptedAnswers: ['A'], set: { scoring: 'all' } },
    };
    const back = deserializeFormField(data) as ImageChoiceField;
    expect(back).toBeInstanceOf(ImageChoiceField);
    expect(back.options).toEqual(['A', 'B']);
    expect(back.optionImages).toEqual([IMG, '']);
    expect(back.multiple).toBe(true);
    expect(back.grading?.acceptedAnswers).toEqual(['A']);
  });
});

describe('image choice settings schema', () => {
  const schema = getFieldValidationSchema(FieldType.IMAGE_CHOICE_FIELD);
  const base = { label: 'Q', options: ['A', 'B'], optionImages: [IMG, ''], multiple: false };

  it('accepts a valid config', () => {
    expect(schema.safeParse(base).success).toBe(true);
    expect(schema.safeParse({ ...base, optionImages: [] }).success).toBe(true);
  });

  it('rejects too few, too many, empty and duplicate options', () => {
    expect(schema.safeParse({ ...base, options: ['A'], optionImages: [''] }).success).toBe(false);
    const many = Array.from({ length: 13 }, (_, i) => `o${i}`);
    expect(schema.safeParse({ ...base, options: many, optionImages: many.map(() => '') }).success).toBe(false);
    expect(schema.safeParse({ ...base, options: ['A', ''] }).success).toBe(false);
    expect(schema.safeParse({ ...base, options: ['A', 'A'] }).success).toBe(false);
  });

  it('rejects a several-answer key on a single-pick field but allows it when several can be picked', () => {
    const key = { mode: 'set' as const, pointValue: 1, acceptedAnswers: ['A', 'B'], set: { scoring: 'all' as const } };
    expect(schema.safeParse({ ...base, multiple: false, grading: key }).success).toBe(false);
    expect(schema.safeParse({ ...base, multiple: false, grading: { ...key, acceptedAnswers: ['A'] } }).success).toBe(true);
    expect(schema.safeParse({ ...base, multiple: true, grading: key }).success).toBe(true);
  });

  it('rejects unsafe or misaligned images', () => {
    expect(schema.safeParse({ ...base, optionImages: ['javascript:alert(1)', ''] }).success).toBe(false);
    expect(schema.safeParse({ ...base, optionImages: [IMG] }).success).toBe(false);
  });
});

describe('image choice quiz, prefill, conditions', () => {
  it('is gradable in set mode', () => {
    expect(isGradableFieldType(FieldType.IMAGE_CHOICE_FIELD)).toBe(true);
    expect(buildAnswerKeyGrading(FieldType.IMAGE_CHOICE_FIELD, ['A'])?.mode).toBe('set');
  });

  it('keys a single-pick image choice with one answer only', () => {
    expect(buildAnswerKeyGrading(FieldType.IMAGE_CHOICE_FIELD, ['A', 'B'], 1, false)?.acceptedAnswers).toEqual(['A']);
    expect(buildAnswerKeyGrading(FieldType.IMAGE_CHOICE_FIELD, ['A', 'B'], 1, true)?.acceptedAnswers).toEqual(['A', 'B']);
    expect(buildAnswerKeyGrading(FieldType.CHECKBOX_FIELD, ['A', 'B'])?.acceptedAnswers).toEqual(['A', 'B']);
  });

  it('clampSinglePickGrading reduces a key to its first answer and leaves a fitting one alone', () => {
    const key = { mode: 'set' as const, pointValue: 1, acceptedAnswers: ['A', 'B'] };
    expect(clampSinglePickGrading(key).acceptedAnswers).toEqual(['A']);
    const one = { ...key, acceptedAnswers: ['A'] };
    expect(clampSinglePickGrading(one)).toBe(one);
    expect(clampSinglePickGrading(undefined)).toBeUndefined();
  });

  it('prefill returns labels as an array, one for a single-pick field', () => {
    const single = new ImageChoiceField('i1', 'Q', '', '', '', new FillableFormFieldValidation(false), ['A', 'B']);
    const multi = new ImageChoiceField('i2', 'Q', '', '', '', new FillableFormFieldValidation(false), ['A', 'B'], [], true);
    expect(coercePrefillValue(single, ['a', 'B'])).toEqual(['A']);
    expect(coercePrefillValue(multi, ['a', 'B'])).toEqual(['A', 'B']);
    expect(coercePrefillValue(multi, ['zzz'])).toBeUndefined();
  });

  it('works as a contains trigger', () => {
    const f = new ImageChoiceField('i1', 'Q', '', '', '', new FillableFormFieldValidation(false), ['A', 'B']);
    const target = new ImageChoiceField('t', 'T', '', '', '', new FillableFormFieldValidation(false), ['A', 'B']);
    const schema = { pages: [{ id: 'p1', title: 'P', order: 0, fields: [f, target] }] };
    const rules: ConditionalRule[] = [
      {
        id: 'c1',
        enabled: true,
        combinator: 'all',
        terms: [{ fieldId: 'i1', operator: 'contains', value: 'A' }],
        actions: [{ type: 'showField', fieldIds: ['t'] }],
      },
    ];
    const hidden = (answer: string[]) =>
      evaluateConditions(rules, { p1: { i1: answer } }, schema).hiddenFieldIds.has('t');
    expect(hidden(['A'])).toBe(false);
    expect(hidden(['B'])).toBe(true);
    expect(hidden([])).toBe(true);
  });
});
