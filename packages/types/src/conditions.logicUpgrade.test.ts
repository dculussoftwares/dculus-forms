import { describe, it, expect } from 'vitest';
import {
  evaluateConditions,
  detectConditionCycles,
  sanitizeConditions,
  stripHiddenResponses,
  type ConditionalRule,
  type ConditionTerm,
} from './conditions.js';
import { computeLogicHealth, cleanupRuleReferences } from './logicHealth.js';
import { buildFlowSteps } from './formFlow.js';
import {
  FormPage,
  NumberField,
  DateField,
  TextInputField,
  HiddenField,
  FillableFormFieldValidation,
  TextFieldValidation,
} from './index.js';

const opt = new FillableFormFieldValidation(false);
const tv = new TextFieldValidation(false);

// p1: age(number) when(date) name | p2: q2 (required) | p3: q3 (required), utm(hidden param) | p4: q4
const pages = (): FormPage[] => [
  {
    id: 'p1',
    title: 'P1',
    order: 0,
    fields: [
      new NumberField('age', 'Age', '', '', '', '', opt),
      new DateField('when', 'When', '', '', '', '', opt),
      new TextInputField('name', 'Name', '', '', '', '', tv),
    ],
  },
  { id: 'p2', title: 'P2', order: 1, fields: [new TextInputField('q2', 'Q2', '', '', '', '', new TextFieldValidation(true))] },
  {
    id: 'p3',
    title: 'P3',
    order: 2,
    fields: [
      new TextInputField('q3', 'Q3', '', '', '', '', new TextFieldValidation(true)),
      new HiddenField('utm', 'utm', '', '', '', '', opt, 'utm'),
    ],
  },
  { id: 'p4', title: 'P4', order: 3, fields: [new TextInputField('q4', 'Q4', '', '', '', '', tv)] },
];

const rule = (terms: ConditionTerm[], actions: ConditionalRule['actions'], extra: Partial<ConditionalRule> = {}): ConditionalRule => ({
  id: 'r',
  enabled: true,
  combinator: 'all',
  terms,
  actions,
  ...extra,
});

const hideQ2 = [{ type: 'hideField' as const, fieldIds: ['q2'] }];
const between = (fieldId: string, value: unknown, valueTo: unknown): ConditionTerm =>
  ({ fieldId, operator: 'between', value, valueTo }) as ConditionTerm;

const matches = (term: ConditionTerm, answers: Record<string, unknown>): boolean => {
  const res = evaluateConditions([rule([term], hideQ2)], { p1: answers }, { pages: pages() });
  return res.hiddenFieldIds.has('q2');
};

describe('between operator — number', () => {
  const t = between('age', 18, 65);
  it('is inclusive on both bounds', () => {
    expect(matches(t, { age: 18 })).toBe(true);
    expect(matches(t, { age: 65 })).toBe(true);
    expect(matches(t, { age: 30 })).toBe(true);
    expect(matches(t, { age: 17.99 })).toBe(false);
    expect(matches(t, { age: 65.01 })).toBe(false);
  });
  it('treats 0 as a filled value inside the range', () => {
    expect(matches(between('age', -1, 1), { age: 0 })).toBe(true);
  });
  it('never matches an empty or missing answer', () => {
    expect(matches(t, { age: '' })).toBe(false);
    expect(matches(t, {})).toBe(false);
    expect(matches(t, { age: undefined })).toBe(false);
  });
  it('reads reversed bounds as the same range', () => {
    const reversed = between('age', 65, 18);
    expect(matches(reversed, { age: 40 })).toBe(true);
    expect(matches(reversed, { age: 18 })).toBe(true);
    expect(matches(reversed, { age: 10 })).toBe(false);
  });
  it('a degenerate range (equal bounds) matches only that value', () => {
    expect(matches(between('age', 5, 5), { age: 5 })).toBe(true);
    expect(matches(between('age', 5, 5), { age: 6 })).toBe(false);
  });
  it('accepts numeric strings on either side', () => {
    expect(matches(between('age', '18', '65'), { age: '20' })).toBe(true);
  });
  it('never matches when a bound is missing or not numeric', () => {
    expect(matches(between('age', 18, undefined), { age: 30 })).toBe(false);
    expect(matches(between('age', undefined, 65), { age: 30 })).toBe(false);
    expect(matches(between('age', 'abc', 65), { age: 30 })).toBe(false);
    expect(matches(between('age', 18, ''), { age: 30 })).toBe(false);
    expect(matches(between('age', 18, Number.NaN), { age: 30 })).toBe(false);
  });
  it('is not offered for fields that cannot compare ranges (text never matches)', () => {
    expect(matches(between('name', 1, 9), { name: '5' })).toBe(false);
  });
});

describe('between operator — date', () => {
  const t = between('when', '2025-01-01', '2025-12-31');
  it('is inclusive on both bounds', () => {
    expect(matches(t, { when: '2025-01-01' })).toBe(true);
    expect(matches(t, { when: '2025-12-31' })).toBe(true);
    expect(matches(t, { when: '2025-06-15' })).toBe(true);
    expect(matches(t, { when: '2024-12-31' })).toBe(false);
    expect(matches(t, { when: '2026-01-01' })).toBe(false);
  });
  it('never matches an empty answer or a missing bound', () => {
    expect(matches(t, { when: '' })).toBe(false);
    expect(matches(t, {})).toBe(false);
    expect(matches(between('when', '2025-01-01', ''), { when: '2025-06-01' })).toBe(false);
    expect(matches(between('when', undefined, '2025-12-31'), { when: '2025-06-01' })).toBe(false);
  });
  it('reads reversed bounds as the same range', () => {
    expect(matches(between('when', '2025-12-31', '2025-01-01'), { when: '2025-06-15' })).toBe(true);
    expect(matches(between('when', '2025-12-31', '2025-01-01'), { when: '2027-01-01' })).toBe(false);
  });
});

describe('between + existing operators stay backward compatible', () => {
  it('at least / at most still evaluate inclusively', () => {
    const atLeast: ConditionTerm = { fieldId: 'age', operator: 'greaterThanOrEqual', value: 18 };
    const atMost: ConditionTerm = { fieldId: 'age', operator: 'lessThanOrEqual', value: 18 };
    expect(matches(atLeast, { age: 18 })).toBe(true);
    expect(matches(atLeast, { age: 17 })).toBe(false);
    expect(matches(atMost, { age: 18 })).toBe(true);
    expect(matches(atMost, { age: 19 })).toBe(false);
  });
  it('ignores a stray valueTo on non-between operators', () => {
    const t = { fieldId: 'age', operator: 'greaterThan', value: 10, valueTo: 12 } as ConditionTerm;
    expect(matches(t, { age: 50 })).toBe(true);
  });
  it('legacy rules without valueTo / skipToEnd sanitize unchanged', () => {
    const legacy = [
      rule([{ fieldId: 'age', operator: 'greaterThanOrEqual', value: 3 }], [{ type: 'skipToPage', pageId: 'p3' }]),
    ];
    expect(sanitizeConditions(JSON.parse(JSON.stringify(legacy)))).toEqual(legacy);
  });
});

describe('persisted schema', () => {
  it('round-trips between terms and skipToEnd actions', () => {
    const rules = [rule([between('age', 1, 2)], [{ type: 'skipToEnd' }])];
    expect(sanitizeConditions(JSON.parse(JSON.stringify(rules)))).toEqual(rules);
  });
  it('drops a rule with an unknown action or operator rather than throwing', () => {
    const bad = [{ ...rule([between('age', 1, 2)], [{ type: 'skipToEnd' }]), actions: [{ type: 'teleport' }] }];
    expect(sanitizeConditions(bad)).toBeUndefined();
    const badOp = [rule([{ fieldId: 'age', operator: 'roughly' as never, value: 1 }], [{ type: 'skipToEnd' }])];
    expect(sanitizeConditions(badOp)).toBeUndefined();
  });
  it('rejects a non-scalar valueTo', () => {
    const bad = [rule([{ fieldId: 'age', operator: 'between', value: 1, valueTo: ['2'] as never }], [{ type: 'skipToEnd' }])];
    expect(sanitizeConditions(bad)).toBeUndefined();
  });
});

describe('skipToEnd', () => {
  const end = (terms: ConditionTerm[], extra: Partial<ConditionalRule> = {}) =>
    rule(terms, [{ type: 'skipToEnd' }], extra);
  const go: ConditionTerm = { fieldId: 'name', operator: 'equals', value: 'stop' };

  it('hides every later page and question when it fires', () => {
    const res = evaluateConditions([end([go])], { p1: { name: 'stop' } }, { pages: pages() });
    expect([...res.hiddenPageIds].sort()).toEqual(['p2', 'p3', 'p4']);
    expect([...res.hiddenFieldIds].sort()).toEqual(['q2', 'q3', 'q4']);
  });

  it('does nothing when the rule does not match', () => {
    const res = evaluateConditions([end([go])], { p1: { name: 'keep going' } }, { pages: pages() });
    expect(res.hiddenPageIds.size).toBe(0);
    expect(res.hiddenFieldIds.size).toBe(0);
  });

  it('leaves the trigger page and earlier questions on it visible', () => {
    const res = evaluateConditions([end([{ fieldId: 'age', operator: 'equals', value: 1 }])], { p1: { age: 1 } }, { pages: pages() });
    expect(res.hiddenPageIds.has('p1')).toBe(false);
    expect(res.hiddenFieldIds.has('age')).toBe(false);
    expect(res.hiddenFieldIds.has('when')).toBe(true); // later question on the same page, like skipToField
  });

  it('fired from a middle page only hides what follows', () => {
    const r = end([{ fieldId: 'q2', operator: 'equals', value: 'stop' }]);
    const res = evaluateConditions([r], { p2: { q2: 'stop' } }, { pages: pages() });
    expect([...res.hiddenPageIds].sort()).toEqual(['p3', 'p4']);
    expect(res.hiddenPageIds.has('p2')).toBe(false);
  });

  it('keeps URL-parameter hidden fields so their values are still submitted', () => {
    const r = end([{ fieldId: 'q2', operator: 'equals', value: 'stop' }]);
    const res = evaluateConditions([r], { p2: { q2: 'stop' } }, { pages: pages() });
    expect(res.hiddenFieldIds.has('utm')).toBe(false);
  });

  it('a page holding only a URL parameter stays so its value survives the strip', () => {
    const p = pages();
    p.push({ id: 'p5', title: 'P5', order: 4, fields: [new HiddenField('ref', 'ref', '', '', '', '', opt, 'ref')] });
    const answers = { p1: { name: 'stop' }, p5: { ref: 'mail' } };
    const res = evaluateConditions([end([go])], answers, { pages: p });
    expect(res.hiddenPageIds.has('p5')).toBe(false);
    expect(stripHiddenResponses(answers, res).p5).toEqual({ ref: 'mail' });
  });

  it('late pages hidden: the flow ends on the trigger page (submit there)', () => {
    const p = pages();
    const res = evaluateConditions([end([go])], { p1: { name: 'stop' } }, { pages: p });
    const steps = buildFlowSteps(p, 'classic', { hiddenFieldIds: res.hiddenFieldIds, hiddenPageIds: res.hiddenPageIds });
    const pageSteps = steps.filter((s) => s.pageId);
    expect(new Set(pageSteps.map((s) => s.pageId))).toEqual(new Set(['p1']));
  });

  it('required fields on skipped pages do not survive as required or as answers', () => {
    const res = evaluateConditions(
      [end([go]), { ...rule([go], [{ type: 'requireField', fieldIds: ['q4'] }]), id: 'req' }],
      { p1: { name: 'stop' }, p2: { q2: 'typed earlier' } },
      { pages: pages() }
    );
    expect(res.hiddenFieldIds.has('q2')).toBe(true);
    expect(res.requiredOverrides.has('q4')).toBe(false); // hidden-beats-required
    const stripped = stripHiddenResponses({ p1: { name: 'stop' }, p2: { q2: 'typed earlier' } }, res);
    expect(stripped.p2).toBeUndefined();
  });

  it('a later showField cannot revive a skipped question', () => {
    const show: ConditionalRule = rule(
      [{ fieldId: 'name', operator: 'isFilled' }],
      [{ type: 'showField', fieldIds: ['q4'] }],
      { id: 'show' }
    );
    const res = evaluateConditions([show, end([go])], { p1: { name: 'stop' } }, { pages: pages() });
    expect(res.hiddenFieldIds.has('q4')).toBe(true);
  });

  it('uses the latest trigger across terms (all)', () => {
    const r = end([go, { fieldId: 'q2', operator: 'equals', value: 'x' }]);
    const res = evaluateConditions([r], { p1: { name: 'stop' }, p2: { q2: 'x' } }, { pages: pages() });
    expect(res.hiddenPageIds.has('p2')).toBe(false);
    expect(res.hiddenPageIds.has('p3')).toBe(true);
  });

  it('is inert when the trigger is missing, disabled or the field is deleted', () => {
    const ghost = end([{ fieldId: 'ghost', operator: 'isEmpty' }]);
    expect(evaluateConditions([ghost], {}, { pages: pages() }).hiddenPageIds.size).toBe(0);
    const off = end([go], { enabled: false });
    expect(evaluateConditions([off], { p1: { name: 'stop' } }, { pages: pages() }).hiddenPageIds.size).toBe(0);
  });

  it('a hidden trigger deactivates the rule', () => {
    const hider = rule([{ fieldId: 'age', operator: 'isFilled' }], [{ type: 'hideField', fieldIds: ['q2'] }], { id: 'h' });
    const r = end([{ fieldId: 'q2', operator: 'equals', value: 'stop' }]);
    const res = evaluateConditions([hider, r], { p1: { age: 3 }, p2: { q2: 'stop' } }, { pages: pages() });
    expect(res.hiddenPageIds.has('p3')).toBe(false);
  });

  it('works together with OR groups (any)', () => {
    const r = end([go, { fieldId: 'age', operator: 'greaterThanOrEqual', value: 90 }], { combinator: 'any' });
    expect(evaluateConditions([r], { p1: { age: 95 } }, { pages: pages() }).hiddenPageIds.size).toBe(3);
    expect(evaluateConditions([r], { p1: { name: 'stop' } }, { pages: pages() }).hiddenPageIds.size).toBe(3);
    expect(evaluateConditions([r], { p1: { age: 5, name: 'x' } }, { pages: pages() }).hiddenPageIds.size).toBe(0);
  });

  it('is not flagged as a loop and carries no broken references', () => {
    const r = end([go]);
    expect(detectConditionCycles([r], { pages: pages() })).toEqual([]);
    const health = computeLogicHealth([r], pages());
    expect(health.issues).toEqual([]);
    expect(cleanupRuleReferences(r, pages()).rule.actions).toEqual([{ type: 'skipToEnd' }]);
  });
});

describe('match ALL vs ANY', () => {
  const terms: ConditionTerm[] = [
    { fieldId: 'age', operator: 'between', value: 18, valueTo: 30 } as ConditionTerm,
    { fieldId: 'name', operator: 'equals', value: 'vip' },
  ];
  it('all requires every term, any requires one', () => {
    const answers = { p1: { age: 20, name: 'x' } };
    expect(evaluateConditions([rule(terms, hideQ2)], answers, { pages: pages() }).hiddenFieldIds.has('q2')).toBe(false);
    expect(
      evaluateConditions([rule(terms, hideQ2, { combinator: 'any' })], answers, { pages: pages() }).hiddenFieldIds.has('q2')
    ).toBe(true);
  });
});
