import { describe, it, expect } from 'vitest';
import {
  FieldType,
  FillableFormFieldValidation,
  SliderField,
  coercePrefillValue,
  deserializeFormField,
  evaluateConditions,
  formatSliderValue,
  getFieldValidationSchema,
  isGradableFieldType,
  isSliderValueValid,
  normalizeSliderConfig,
  normalizeSliderDefault,
  serializeFormField,
  snapSliderValue,
  buildAnswerKeyGrading,
  type ConditionalRule,
} from '../index';

describe('normalizeSliderConfig', () => {
  it('defaults to 0..100 step 1', () => {
    expect(normalizeSliderConfig(undefined)).toEqual({ minValue: 0, maxValue: 100, step: 1 });
    expect(normalizeSliderConfig({})).toEqual({ minValue: 0, maxValue: 100, step: 1 });
  });

  it('keeps a valid config', () => {
    expect(normalizeSliderConfig({ minValue: 10, maxValue: 50, step: 5 })).toEqual({ minValue: 10, maxValue: 50, step: 5 });
    expect(normalizeSliderConfig({ minValue: -1, maxValue: 1, step: 0.1 })).toEqual({ minValue: -1, maxValue: 1, step: 0.1 });
  });

  it('repairs bad bounds without throwing', () => {
    expect(normalizeSliderConfig({ minValue: 50, maxValue: 10 })).toEqual({ minValue: 0, maxValue: 100, step: 1 });
    expect(normalizeSliderConfig({ minValue: 'x', maxValue: null })).toEqual({ minValue: 0, maxValue: 100, step: 1 });
    expect(normalizeSliderConfig({ minValue: 0, maxValue: 1e12 }).maxValue).toBe(100);
  });

  it('repairs a bad step', () => {
    expect(normalizeSliderConfig({ step: 0 }).step).toBe(1);
    expect(normalizeSliderConfig({ step: -3 }).step).toBe(1);
    expect(normalizeSliderConfig({ minValue: 0, maxValue: 10, step: 50 }).step).toBe(10);
    // never more than 10,000 positions
    expect(normalizeSliderConfig({ minValue: 0, maxValue: 1000000, step: 1 }).step).toBe(100);
  });
});

describe('slider values', () => {
  const config = { minValue: 10, maxValue: 50, step: 5 };
  it('accepts only numbers on a step inside the range', () => {
    expect(isSliderValueValid(10, config)).toBe(true);
    expect(isSliderValueValid(25, config)).toBe(true);
    expect(isSliderValueValid(50, config)).toBe(true);
    for (const bad of [9, 51, 12, '25', null, NaN, Infinity, '']) expect(isSliderValueValid(bad, config)).toBe(false);
  });

  it('tolerates float steps', () => {
    const c = { minValue: 0, maxValue: 1, step: 0.1 };
    expect(isSliderValueValid(0.3, c)).toBe(true);
    expect(isSliderValueValid(0.35, c)).toBe(false);
  });

  it('snaps to the nearest position', () => {
    expect(snapSliderValue(27, config)).toBe(25);
    expect(snapSliderValue(100, config)).toBe(50);
    expect(snapSliderValue(-4, config)).toBe(10);
    expect(snapSliderValue(0.7, { minValue: 0, maxValue: 1, step: 0.1 })).toBe(0.7);
    // a max off the step grid can't be reached
    expect(snapSliderValue(10, { minValue: 0, maxValue: 10, step: 3 })).toBe(9);
  });

  it('drops a default that is not an allowed position', () => {
    expect(normalizeSliderDefault('25', config)).toBe(25);
    expect(normalizeSliderDefault('26', config)).toBeNull();
    expect(normalizeSliderDefault('', config)).toBeNull();
    expect(normalizeSliderDefault('abc', config)).toBeNull();
  });

  it('formats without float noise', () => {
    expect(formatSliderValue(0.30000000000000004)).toBe('0.3');
    expect(formatSliderValue(42)).toBe('42');
    expect(formatSliderValue('7')).toBe('7');
    expect(formatSliderValue('x')).toBe('');
    expect(formatSliderValue('')).toBe('');
  });
});

describe('SliderField', () => {
  const make = (def = '', ...rest: [number?, number?, number?, string?, string?, boolean?]) =>
    new SliderField('s1', 'Satisfaction', def, '', '', '', new FillableFormFieldValidation(false), ...rest);

  it('is a slider_field with normalized config', () => {
    const f = make('', 5, 1);
    expect(f.type).toBe(FieldType.SLIDER_FIELD);
    expect([f.minValue, f.maxValue, f.step]).toEqual([0, 100, 1]);
    expect(f.showValue).toBe(true);
    expect('lowLabel' in f).toBe(false);
    expect('highLabel' in f).toBe(false);
  });

  it('drops an invalid default instead of throwing', () => {
    expect(make('200').defaultValue).toBe('');
    expect(make('40', 0, 100, 10).defaultValue).toBe('40');
    expect(make('45', 0, 100, 10).defaultValue).toBe('');
  });

  it('round-trips every prop and grading', () => {
    const data = {
      ...serializeFormField(make('30', 10, 50, 5, 'Low', 'High', false)),
      grading: { mode: 'numeric', pointValue: 2, acceptedAnswers: ['30'] },
    };
    const back = deserializeFormField(data) as SliderField;
    expect(back).toBeInstanceOf(SliderField);
    expect([back.minValue, back.maxValue, back.step, back.defaultValue]).toEqual([10, 50, 5, '30']);
    expect([back.lowLabel, back.highLabel, back.showValue]).toEqual(['Low', 'High', false]);
    expect(back.grading?.acceptedAnswers).toEqual(['30']);
  });

  it('repairs corrupt stored config on load', () => {
    const back = deserializeFormField({
      id: 's1',
      type: 'slider_field',
      label: 'Q',
      minValue: 'x',
      maxValue: 5,
      step: -1,
      defaultValue: 'zzz',
      showValue: 'no',
    }) as SliderField;
    expect(back).toBeInstanceOf(SliderField);
    expect([back.minValue, back.maxValue, back.step, back.defaultValue, back.showValue]).toEqual([0, 5, 1, '', true]);
  });
});

describe('slider settings schema', () => {
  const schema = getFieldValidationSchema(FieldType.SLIDER_FIELD);
  const base = { label: 'Q', minValue: 0, maxValue: 10, step: 1 };

  it('accepts a valid config', () => {
    expect(schema.safeParse({ ...base, defaultValue: '5', lowLabel: 'Low', showValue: true }).success).toBe(true);
    expect(schema.safeParse({ ...base, defaultValue: '' }).success).toBe(true);
  });

  it('rejects bad ranges, steps, labels and defaults', () => {
    expect(schema.safeParse({ ...base, maxValue: 0 }).success).toBe(false);
    expect(schema.safeParse({ ...base, step: 0 }).success).toBe(false);
    expect(schema.safeParse({ ...base, step: 20 }).success).toBe(false);
    expect(schema.safeParse({ ...base, minValue: Number.NaN }).success).toBe(false);
    expect(schema.safeParse({ ...base, maxValue: 1e6, step: 1 }).success).toBe(false);
    expect(schema.safeParse({ ...base, lowLabel: 'x'.repeat(41) }).success).toBe(false);
    expect(schema.safeParse({ ...base, defaultValue: '11' }).success).toBe(false);
    expect(schema.safeParse({ ...base, defaultValue: '2.5' }).success).toBe(false);
    expect(schema.safeParse({ ...base, label: '' }).success).toBe(false);
  });
});

describe('slider quiz, prefill, conditions', () => {
  it('is gradable in numeric mode', () => {
    expect(isGradableFieldType(FieldType.SLIDER_FIELD)).toBe(true);
    expect(buildAnswerKeyGrading(FieldType.SLIDER_FIELD, ['40'])?.mode).toBe('numeric');
  });

  it('prefill takes only an allowed position', () => {
    const f = new SliderField('s1', 'Q', '', '', '', '', new FillableFormFieldValidation(false), 0, 10, 2);
    expect(coercePrefillValue(f, ['4'])).toBe(4);
    expect(coercePrefillValue(f, ['5'])).toBeUndefined();
    expect(coercePrefillValue(f, ['12'])).toBeUndefined();
    expect(coercePrefillValue(f, ['abc'])).toBeUndefined();
  });

  it('works as a numeric trigger', () => {
    const f = new SliderField('s1', 'Q', '', '', '', '', new FillableFormFieldValidation(false));
    const target = new SliderField('t', 'T', '', '', '', '', new FillableFormFieldValidation(false));
    const schema = { pages: [{ id: 'p1', title: 'P', order: 0, fields: [f, target] }] };
    const rules: ConditionalRule[] = [
      {
        id: 'c1',
        enabled: true,
        combinator: 'all',
        terms: [{ fieldId: 's1', operator: 'greaterThan', value: 50 }],
        actions: [{ type: 'showField', fieldIds: ['t'] }],
      },
    ];
    const hidden = (answer: number | string) =>
      evaluateConditions(rules, { p1: { s1: answer } }, schema).hiddenFieldIds.has('t');
    expect(hidden(70)).toBe(false);
    expect(hidden(20)).toBe(true);
    expect(hidden('')).toBe(true);
  });
});

describe('slider config edge cases', () => {
  it('keeps an on-grid decimal max selectable and valid', () => {
    const config = { minValue: 0, maxValue: 0.3, step: 0.1 };
    expect(snapSliderValue(0.3, config)).toBe(0.3);
    expect(snapSliderValue(5, config)).toBe(0.3);
    expect(isSliderValueValid(0.3, config)).toBe(true);
  });

  it('still clamps an off-grid max down', () => {
    expect(snapSliderValue(0.35, { minValue: 0, maxValue: 0.35, step: 0.1 })).toBe(0.3);
  });

  it('never snaps above a max that is not on the step grid', () => {
    const config = { minValue: 0, maxValue: 5e-10, step: 3e-10 };
    expect(snapSliderValue(5e-10, config)).toBe(3e-10);
  });

  it('falls back to the defaults when rounding collapses a very narrow range', () => {
    const config = normalizeSliderConfig({ minValue: 100000000, maxValue: 100000000.0001, step: 0.0001 });
    expect(config.maxValue).toBeGreaterThan(config.minValue);
    expect(config.step).toBeGreaterThan(0);
  });
});
