import { describe, it, expect } from 'vitest';
import type { ConditionalRule, FormPage } from '../index.js';
import {
  checkBackwardReference,
  checkRuleReferences,
  cleanupRuleReferences,
  computeLogicHealth,
  isOptionValueTerm,
} from '../logicHealth.js';

// Plain JSON pages, the shape the backend reads from the Y.js document.
const pages = (raw: Array<{ id: string; fields: Array<Record<string, unknown>> }>): FormPage[] =>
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
      { id: 'contact', type: 'radio_field', options: ['Email', 'Phone'] },
      { id: 'phone', type: 'text_input_field' },
    ],
  },
  { id: 'p2', fields: [{ id: 'comments', type: 'text_area_field' }] },
]);

describe('isOptionValueTerm', () => {
  it('is true for choice fields with a value operator, whatever the type case', () => {
    expect(isOptionValueTerm('radio_field', 'equals')).toBe(true);
    expect(isOptionValueTerm('RADIO_FIELD', 'equals')).toBe(true);
    expect(isOptionValueTerm('radio_field', 'isFilled')).toBe(false);
    expect(isOptionValueTerm('text_input_field', 'equals')).toBe(false);
  });
});

describe('checkRuleReferences', () => {
  it('reports missing fields, pages and stale option values', () => {
    const result = checkRuleReferences(
      rule({
        terms: [
          { fieldId: 'contact', operator: 'equals', value: 'SMS' },
          { fieldId: 'gone', operator: 'isFilled' },
        ],
        actions: [
          { type: 'showField', fieldIds: ['phone', 'gone-target'] },
          { type: 'hidePage', pageId: 'p9' },
        ],
      }),
      FORM
    );
    expect(result).toEqual({
      missingTermFieldIds: ['gone'],
      staleOptionValues: [{ fieldId: 'contact', value: 'SMS' }],
      missingActionFieldIds: ['gone-target'],
      missingActionPageIds: ['p9'],
      hasBrokenReferences: true,
    });
  });

  it('accepts a rule whose references all exist', () => {
    const result = checkRuleReferences(
      rule({
        terms: [{ fieldId: 'contact', operator: 'equals', value: 'Phone' }],
        actions: [{ type: 'showField', fieldIds: ['phone'] }],
      }),
      FORM
    );
    expect(result.hasBrokenReferences).toBe(false);
  });
});

describe('checkBackwardReference', () => {
  it('flags a rule that changes an earlier page than its trigger', () => {
    const backward = rule({
      terms: [{ fieldId: 'comments', operator: 'isFilled' }],
      actions: [{ type: 'hideField', fieldIds: ['phone'] }],
    });
    expect(checkBackwardReference(backward, FORM).hasBackwardReference).toBe(true);
  });
});

describe('cleanupRuleReferences', () => {
  it('strips dangling targets and reports an empty husk', () => {
    const { rule: cleaned, wouldBeEmpty } = cleanupRuleReferences(
      rule({
        terms: [{ fieldId: 'gone', operator: 'isFilled' }],
        actions: [{ type: 'showField', fieldIds: ['phone'] }],
      }),
      FORM
    );
    expect(cleaned.terms).toEqual([]);
    expect(wouldBeEmpty).toBe(true);
  });
});

describe('computeLogicHealth', () => {
  it('finds broken references, loops and unreachable fields in plain JSON pages', () => {
    const health = computeLogicHealth(
      [
        rule({
          id: 'broken',
          terms: [{ fieldId: 'gone', operator: 'isFilled' }],
          actions: [{ type: 'showField', fieldIds: ['phone'] }],
        }),
        rule({
          id: 'loop',
          terms: [{ fieldId: 'contact', operator: 'equals', value: 'Email' }],
          actions: [{ type: 'hideField', fieldIds: ['contact'] }],
        }),
        rule({ id: 'off', enabled: false }),
      ],
      FORM
    );
    const kinds = health.issues.map((issue) => `${issue.kind}:${issue.ruleIds.join(',')}`);
    expect(kinds).toEqual(
      expect.arrayContaining(['brokenReference:broken', 'circular:loop', 'unreachableField:broken'])
    );
    expect(health.issues.find((issue) => issue.kind === 'unreachableField')?.detail.fieldId).toBe('phone');
    expect(health.disabledCount).toBe(1);
    expect(health.enabledCount).toBe(2);
    expect(health.ruleIdsWithIssues.has('off')).toBe(false);
  });

  it('reports nothing for a healthy form', () => {
    const health = computeLogicHealth(
      [
        rule({
          terms: [{ fieldId: 'contact', operator: 'equals', value: 'Phone' }],
          actions: [{ type: 'showField', fieldIds: ['phone'] }],
        }),
      ],
      FORM
    );
    expect(health.issues).toEqual([]);
  });
});

describe('ineffective skips', () => {
  const skipRule = (pageId: string) =>
    rule({
      terms: [{ fieldId: 'comments', operator: 'isFilled' }],
      actions: [{ type: 'skipToPage', pageId }],
    });

  it('flags a skip to the trigger page or an earlier one', () => {
    expect(computeLogicHealth([skipRule('p1')], FORM).issues.map((i) => i.kind)).toContain('ineffectiveSkip');
    expect(computeLogicHealth([skipRule('p2')], FORM).issues.map((i) => i.kind)).toContain('ineffectiveSkip');
  });

  it('accepts a forward skip', () => {
    const forward = rule({
      terms: [{ fieldId: 'contact', operator: 'equals', value: 'Email' }],
      actions: [{ type: 'skipToPage', pageId: 'p2' }],
    });
    expect(computeLogicHealth([forward], FORM).issues).toEqual([]);
  });
});
