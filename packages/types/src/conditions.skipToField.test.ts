import { describe, it, expect } from 'vitest';
import {
  evaluateConditions,
  stripHiddenResponses,
  detectConditionCycles,
  sanitizeConditions,
  type ConditionalRule,
} from './conditions.js';
import { FormPage, HiddenField, FillableFormFieldValidation, TextInputField, TextFieldValidation } from './index.js';
import { buildFlowSteps } from './formFlow.js';

const tv = new TextFieldValidation(false);
const f = (id: string) => new TextInputField(id, id, '', '', '', '', tv);

// p1: a b c | p2: d | p3: e f
const pages: FormPage[] = [
  { id: 'p1', title: 'P1', order: 0, fields: [f('a'), f('b'), f('c')] },
  { id: 'p2', title: 'P2', order: 1, fields: [f('d')] },
  { id: 'p3', title: 'P3', order: 2, fields: [f('e'), f('f')] },
];
const schema = { pages };

const skip = (from: string, to: string, id = 'r'): ConditionalRule => ({
  id,
  enabled: true,
  combinator: 'all',
  terms: [{ fieldId: from, operator: 'equals', value: 'go' }],
  actions: [{ type: 'skipToField', fieldId: to }],
});

describe('skipToField', () => {
  it('same page: hides strictly-between questions', () => {
    const res = evaluateConditions([skip('a', 'c')], { p1: { a: 'go' } }, schema);
    expect([...res.hiddenFieldIds]).toEqual(['b']);
    expect(res.hiddenPageIds.size).toBe(0);
  });

  it('does nothing when the rule does not match', () => {
    const res = evaluateConditions([skip('a', 'c')], { p1: { a: 'no' } }, schema);
    expect(res.hiddenFieldIds.size).toBe(0);
  });

  it('across pages: hides the rest of the trigger page, middle pages and head of the target page', () => {
    const res = evaluateConditions([skip('a', 'f')], { p1: { a: 'go' } }, schema);
    expect([...res.hiddenFieldIds].sort()).toEqual(['b', 'c', 'd', 'e']);
    // p2 is left entirely empty so it becomes a hidden page
    expect(res.hiddenPageIds.has('p2')).toBe(true);
    expect(res.hiddenPageIds.has('p1')).toBe(false);
    expect(res.hiddenPageIds.has('p3')).toBe(false);
  });

  it('keeps hidden (URL parameter) fields in the skipped range, and classic still skips the page', () => {
    const utm = new HiddenField('utm', 'utm', 'x', '', '', '', new FillableFormFieldValidation(false), 'utm');
    const withUtm = {
      pages: [pages[0], { ...pages[1], fields: [f('d'), utm] }, pages[2]],
    };
    const answers = { p1: { a: 'go' }, p2: { utm: 'campaign' } };
    const res = evaluateConditions([skip('a', 'f')], answers, withUtm);
    expect(res.hiddenFieldIds.has('utm')).toBe(false);
    expect(stripHiddenResponses(answers, res).p2).toEqual({ utm: 'campaign' });
    // p2 has nothing left to answer, so neither presentation stops on it
    expect(buildFlowSteps(withUtm.pages, 'multipage', res).map((s) => s.pageId)).toEqual(['p1', 'p3']);
    expect(buildFlowSteps(withUtm.pages, 'cards', res).map((s) => s.key)).toEqual(['p1::a', 'p3::f']);
  });

  it('latest-positioned term field is the trigger', () => {
    const rule: ConditionalRule = {
      id: 'r',
      enabled: true,
      combinator: 'all',
      terms: [
        { fieldId: 'b', operator: 'equals', value: 'go' },
        { fieldId: 'a', operator: 'equals', value: 'go' },
      ],
      actions: [{ type: 'skipToField', fieldId: 'd' }],
    };
    const res = evaluateConditions([rule], { p1: { a: 'go', b: 'go' } }, schema);
    expect([...res.hiddenFieldIds]).toEqual(['c']);
  });

  it('backward, same-field and missing targets are no-ops', () => {
    for (const target of ['a', 'b', 'nope']) {
      const res = evaluateConditions([skip('b', target)], { p1: { b: 'go' } }, schema);
      expect(res.hiddenFieldIds.size).toBe(0);
      expect(res.hiddenPageIds.size).toBe(0);
    }
  });

  it('adjacent target hides nothing', () => {
    const res = evaluateConditions([skip('a', 'b')], { p1: { a: 'go' } }, schema);
    expect(res.hiddenFieldIds.size).toBe(0);
  });

  it('multiple skips from the same trigger: the furthest target wins', () => {
    const rules = [skip('a', 'c', 'r1'), skip('a', 'e', 'r2')];
    const res = evaluateConditions(rules, { p1: { a: 'go' } }, schema);
    expect([...res.hiddenFieldIds].sort()).toEqual(['b', 'c', 'd']);
  });

  it('skips from different triggers are unioned', () => {
    const rules = [skip('a', 'c', 'r1'), skip('c', 'e', 'r2')];
    const res = evaluateConditions(rules, { p1: { a: 'go', c: 'go' } }, schema);
    expect([...res.hiddenFieldIds].sort()).toEqual(['b', 'd']);
  });

  it('skipped questions are not required and are stripped on submit', () => {
    const rule = skip('a', 'e');
    const rules: ConditionalRule[] = [
      rule,
      {
        id: 'req',
        enabled: true,
        combinator: 'all',
        terms: [{ fieldId: 'a', operator: 'equals', value: 'go' }],
        actions: [{ type: 'requireField', fieldIds: ['b', 'f'] }],
      },
    ];
    const answers = { p1: { a: 'go', b: 'x', c: 'y' }, p2: { d: 'z' }, p3: { e: 'ok', f: 'ok' } };
    const res = evaluateConditions(rules, answers, schema);
    expect(res.requiredOverrides.has('b')).toBe(false); // hidden beats required
    expect(res.requiredOverrides.get('f')).toBe(true);
    const stripped = stripHiddenResponses(answers, res);
    expect(stripped).toEqual({ p1: { a: 'go' }, p3: { e: 'ok', f: 'ok' } });
  });

  it('skip beats showField aimed into the skipped range, hideField is redundant', () => {
    const rules: ConditionalRule[] = [
      skip('a', 'e'),
      {
        id: 'show',
        enabled: true,
        combinator: 'all',
        terms: [{ fieldId: 'a', operator: 'equals', value: 'go' }],
        actions: [
          { type: 'showField', fieldIds: ['c'] },
          { type: 'hideField', fieldIds: ['b'] },
        ],
      },
    ];
    const res = evaluateConditions(rules, { p1: { a: 'go' } }, schema);
    expect(res.hiddenFieldIds.has('c')).toBe(true);
    expect(res.hiddenFieldIds.has('b')).toBe(true);
  });

  it('target hidden by another rule stays hidden; skipToPage and skipToField combine', () => {
    const rules: ConditionalRule[] = [
      skip('a', 'c', 'r1'),
      {
        id: 'r2',
        enabled: true,
        combinator: 'all',
        terms: [{ fieldId: 'a', operator: 'equals', value: 'go' }],
        actions: [
          { type: 'hideField', fieldIds: ['c'] },
          { type: 'skipToPage', pageId: 'p3' },
        ],
      },
    ];
    const res = evaluateConditions(rules, { p1: { a: 'go' } }, schema);
    expect(res.hiddenFieldIds.has('c')).toBe(true);
    expect(res.hiddenFieldIds.has('b')).toBe(true);
    expect(res.hiddenPageIds.has('p2')).toBe(true);
  });

  it('ignores deleted fields when ordering', () => {
    const deleted = f('b');
    deleted.deleted = true as never;
    const s = { pages: [{ ...pages[0], fields: [f('a'), deleted, f('c')] }] };
    const res = evaluateConditions([skip('a', 'c')], { p1: { a: 'go' } }, s);
    expect(res.hiddenFieldIds.size).toBe(0);
  });

  it('is part of cycle detection (skip hides the trigger of a later rule that feeds back)', () => {
    const rules: ConditionalRule[] = [
      skip('a', 'e', 'r1'),
      {
        id: 'r2',
        enabled: true,
        combinator: 'all',
        terms: [{ fieldId: 'd', operator: 'equals', value: 'x' }],
        actions: [{ type: 'hideField', fieldIds: ['a'] }],
      },
    ];
    // r1 affects d (skip range) and r2 depends on d; r2 affects a which r1 depends on
    expect(detectConditionCycles(rules, schema)).toHaveLength(1);
  });

  it('sanitizeConditions keeps valid skipToField and drops malformed ones', () => {
    const good = skip('a', 'c');
    const bad = { ...skip('a', 'c', 'bad'), actions: [{ type: 'skipToField', fieldId: '' }] };
    const noId = { ...skip('a', 'c', 'bad2'), actions: [{ type: 'skipToField' }] };
    expect(sanitizeConditions([good, bad, noId])).toEqual([good]);
  });
});
