import { describe, it, expect } from 'vitest';
import { evaluateConditions, type ConditionalRule } from '../conditions.js';
import { computeLogicHealth } from '../logicHealth.js';
import {
  checkboxFieldValidationSchema,
  emailFieldValidationSchema,
  radioFieldValidationSchema,
  selectFieldValidationSchema,
  MAX_CHOICE_OPTIONS,
} from '../validation.js';
import type { FormPage } from '../index.js';

const pages = (raw: Array<{ id: string; fields: Array<Record<string, unknown>> }>) =>
  raw as unknown as FormPage[];

const rule = (overrides: Partial<ConditionalRule>): ConditionalRule => ({
  id: 'r1',
  enabled: true,
  combinator: 'all',
  terms: [],
  actions: [],
  ...overrides,
});

const FORM = pages([
  {
    id: 'p1',
    fields: [
      { id: 'age', type: 'number_field' },
      { id: 'note', type: 'text_input_field' },
    ],
  },
  { id: 'p2', fields: [{ id: 'extra', type: 'text_input_field' }] },
  { id: 'p3', fields: [{ id: 'last', type: 'text_input_field' }] },
]);

describe('at least / at most operators', () => {
  const answers = (value: number) => ({ p1: { age: value } });
  const hides = (operator: 'greaterThanOrEqual' | 'lessThanOrEqual', value: number, answer: number) =>
    evaluateConditions(
      [
        rule({
          terms: [{ fieldId: 'age', operator, value }],
          actions: [{ type: 'hideField', fieldIds: ['note'] }],
        }),
      ],
      answers(answer),
      { pages: FORM }
    ).hiddenFieldIds.has('note');

  it('greaterThanOrEqual matches the boundary', () => {
    expect(hides('greaterThanOrEqual', 18, 18)).toBe(true);
    expect(hides('greaterThanOrEqual', 18, 17)).toBe(false);
  });

  it('lessThanOrEqual matches the boundary', () => {
    expect(hides('lessThanOrEqual', 18, 18)).toBe(true);
    expect(hides('lessThanOrEqual', 18, 19)).toBe(false);
  });
});

describe('a rule that hides its own trigger', () => {
  it('leaves the field visible (contradictory rules resolve to visible)', () => {
    const result = evaluateConditions(
      [
        rule({
          terms: [{ fieldId: 'note', operator: 'equals', value: 'x' }],
          actions: [{ type: 'hideField', fieldIds: ['note'] }],
        }),
      ],
      { p1: { note: 'x' } },
      { pages: FORM }
    );
    expect(result.hiddenFieldIds.has('note')).toBe(false);
  });
});

describe('computeLogicHealth: duplicates and backward skips', () => {
  const base = {
    terms: [{ fieldId: 'age', operator: 'equals' as const, value: 1 }],
    actions: [{ type: 'hideField' as const, fieldIds: ['extra'] }],
  };

  it('flags identical rules together', () => {
    const health = computeLogicHealth([rule({ id: 'a', ...base }), rule({ id: 'b', ...base })], FORM);
    const issue = health.issues.find((i) => i.kind === 'duplicateRule');
    expect(issue?.ruleIds).toEqual(['a', 'b']);
  });

  it('does not flag rules that differ', () => {
    const other = rule({ id: 'b', terms: [{ fieldId: 'age', operator: 'equals', value: 2 }], actions: base.actions });
    const health = computeLogicHealth([rule({ id: 'a', ...base }), other], FORM);
    expect(health.issues.some((i) => i.kind === 'duplicateRule')).toBe(false);
  });

  it('flags a skip that does not go forward', () => {
    const skip = rule({
      terms: [{ fieldId: 'extra', operator: 'isFilled' }],
      actions: [{ type: 'skipToPage', pageId: 'p1' }],
    });
    expect(computeLogicHealth([skip], FORM).issues.some((i) => i.kind === 'backwardSkip')).toBe(true);
  });

  it('accepts a forward skip', () => {
    const skip = rule({
      terms: [{ fieldId: 'age', operator: 'isFilled' }],
      actions: [{ type: 'skipToPage', pageId: 'p3' }],
    });
    expect(computeLogicHealth([skip], FORM).issues.some((i) => i.kind === 'backwardSkip')).toBe(false);
  });
});

describe('builder validation', () => {
  const checkbox = (min: number, options: string[]) =>
    checkboxFieldValidationSchema.safeParse({
      label: 'Pick',
      options,
      validation: { required: false, minSelections: min },
    });

  it('checkbox minimum above the option count fails like the maximum does', () => {
    const result = checkbox(5, ['A', 'B']);
    expect(result.success).toBe(false);
    const paths = result.success ? [] : result.error.issues.map((i) => i.path.join('.'));
    expect(paths).toContain('validation.minSelections');
  });

  it('checkbox minimum within the option count passes', () => {
    expect(checkbox(2, ['A', 'B']).success).toBe(true);
  });

  it('a dropdown with only blank options is rejected', () => {
    expect(selectFieldValidationSchema.safeParse({ label: 'Pick', options: [''] }).success).toBe(false);
    expect(selectFieldValidationSchema.safeParse({ label: 'Pick', options: ['A'] }).success).toBe(true);
  });

  it('option lists are capped', () => {
    const many = Array.from({ length: MAX_CHOICE_OPTIONS + 1 }, (_, i) => `Option ${i}`);
    expect(radioFieldValidationSchema.safeParse({ label: 'Pick', options: many }).success).toBe(false);
    expect(radioFieldValidationSchema.safeParse({ label: 'Pick', options: many.slice(0, 5) }).success).toBe(true);
  });

  it('an email default must be an email', () => {
    expect(emailFieldValidationSchema.safeParse({ label: 'E', defaultValue: 'nope' }).success).toBe(false);
    expect(emailFieldValidationSchema.safeParse({ label: 'E', defaultValue: 'a@b.co' }).success).toBe(true);
    expect(emailFieldValidationSchema.safeParse({ label: 'E', defaultValue: '' }).success).toBe(true);
  });
});
