import { describe, it, expect } from 'vitest';
import {
  FieldType,
  FillableFormFieldValidation,
  YesNoField,
  coercePrefillValue,
  deserializeFormField,
  formatYesNoValue,
  getFieldValidationSchema,
  getYesNoLabels,
  isYesNoValue,
  serializeFormField,
  evaluateConditions,
  buildAnswerKeyGrading,
  isGradableFieldType,
  type ConditionalRule,
} from '../index';

describe('yes/no helpers', () => {
  it('only accepts the canonical keys, never booleans or labels', () => {
    expect(isYesNoValue('yes')).toBe(true);
    expect(isYesNoValue('no')).toBe(true);
    for (const bad of ['Yes', 'YES', true, false, 1, '', null, undefined]) expect(isYesNoValue(bad)).toBe(false);
  });

  it('falls back to Yes/No and trims custom labels', () => {
    expect(getYesNoLabels(null)).toEqual({ yes: 'Yes', no: 'No' });
    expect(getYesNoLabels({ yesLabel: '  Agree ', noLabel: '' })).toEqual({ yes: 'Agree', no: 'No' });
    expect(formatYesNoValue('yes', { yesLabel: 'Agree' })).toBe('Agree');
    expect(formatYesNoValue('no')).toBe('No');
    expect(formatYesNoValue('maybe')).toBe('');
  });
});

describe('YesNoField', () => {
  const make = (def = '', yes?: string, no?: string) =>
    new YesNoField('y1', 'Consent', def, '', '', '', new FillableFormFieldValidation(true), yes, no);

  it('is a yes_no_field without label props by default', () => {
    const f = make();
    expect(f.type).toBe(FieldType.YES_NO_FIELD);
    expect('yesLabel' in f).toBe(false);
    expect('noLabel' in f).toBe(false);
  });

  it('drops an invalid default instead of throwing', () => {
    expect(make('maybe').defaultValue).toBe('');
    expect(make('yes').defaultValue).toBe('yes');
  });

  it('round-trips custom labels and grading', () => {
    const data = {
      ...serializeFormField(make('no', 'Agree', 'Disagree')),
      grading: { mode: 'exact', pointValue: 1, acceptedAnswers: ['yes'] },
    };
    const back = deserializeFormField(data) as YesNoField;
    expect(back).toBeInstanceOf(YesNoField);
    expect([back.yesLabel, back.noLabel, back.defaultValue]).toEqual(['Agree', 'Disagree', 'no']);
    expect(back.grading?.acceptedAnswers).toEqual(['yes']);
  });
});

describe('yes/no settings schema, quiz, prefill', () => {
  const schema = getFieldValidationSchema(FieldType.YES_NO_FIELD);
  it('validates labels and default', () => {
    expect(schema.safeParse({ label: 'Q', yesLabel: 'Agree', defaultValue: 'yes' }).success).toBe(true);
    expect(schema.safeParse({ label: 'Q', yesLabel: 'x'.repeat(41) }).success).toBe(false);
    expect(schema.safeParse({ label: 'Q', defaultValue: 'Yes' }).success).toBe(false);
  });

  it('is gradable in exact mode', () => {
    expect(isGradableFieldType(FieldType.YES_NO_FIELD)).toBe(true);
    expect(buildAnswerKeyGrading(FieldType.YES_NO_FIELD, ['yes'])?.mode).toBe('exact');
  });

  it('prefill accepts yes/no style words only', () => {
    const f = new YesNoField('y1', 'Q', '', '', '', '', new FillableFormFieldValidation(false));
    expect(coercePrefillValue(f, ['Yes'])).toBe('yes');
    expect(coercePrefillValue(f, ['false'])).toBe('no');
    expect(coercePrefillValue(f, ['maybe'])).toBeUndefined();
  });

  it('works as an equals trigger', () => {
    const f = new YesNoField('y1', 'Q', '', '', '', '', new FillableFormFieldValidation(false));
    const target = new YesNoField('t', 'T', '', '', '', '', new FillableFormFieldValidation(false));
    const schema = { pages: [{ id: 'p1', title: 'P', order: 0, fields: [f, target] }] };
    const rules: ConditionalRule[] = [
      {
        id: 'c1',
        enabled: true,
        combinator: 'all',
        terms: [{ fieldId: 'y1', operator: 'equals', value: 'yes' }],
        actions: [{ type: 'showField', fieldIds: ['t'] }],
      },
    ];
    const hidden = (answer: string) =>
      evaluateConditions(rules, { p1: { y1: answer } }, schema).hiddenFieldIds.has('t');
    expect(hidden('yes')).toBe(false);
    expect(hidden('no')).toBe(true);
  });
});
