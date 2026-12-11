import { describe, it, expect } from 'vitest';
import {
  FillableFormFieldValidation,
  GridField,
  HiddenField,
  RichTextFormField,
  TextFieldValidation,
  TextInputField,
  buildFlowSteps,
  findFirstInvalidStep,
  makeStepKey,
  parseStepKey,
  reconcileStepIndex,
  resolveResumeKey,
  stepProgress,
  type FlowStep,
  type FormField,
  type FormPage,
} from './index';

const text = (id: string, extra: Partial<FormField> = {}): FormField =>
  Object.assign(new TextInputField(id, id, '', '', '', '', new TextFieldValidation(false)), extra);
const rich = (id: string, extra: Partial<FormField> = {}): FormField =>
  Object.assign(new RichTextFormField(id, id), extra);
const hiddenType = (id: string): FormField =>
  new HiddenField(id, id, '', '', '', '', new FillableFormFieldValidation(false), id);
const grid = (id: string): FormField => new GridField(id, [50, 50]);
const inGrid = (field: FormField, gridId: string, col = 0): FormField =>
  Object.assign(field, { gridId, gridColumn: col });
const page = (id: string, fields: FormField[]): FormPage => ({
  id,
  title: id,
  fields,
  order: 0,
});
const keys = (steps: FlowStep[]) => steps.map((s) => s.key);
const set = (...ids: string[]) => new Set(ids);

describe('step keys', () => {
  it('round-trips', () => {
    expect(makeStepKey('p1', 'f1')).toBe('p1::f1');
    expect(parseStepKey('p1::f1')).toEqual({ pageId: 'p1', anchorId: 'f1' });
  });
  it('plain page id has no anchor', () => {
    expect(parseStepKey('p1')).toEqual({ pageId: 'p1' });
  });
});

describe('buildFlowSteps multipage (classic parity)', () => {
  const pages = [
    page('p1', [text('a'), rich('r')]),
    page('p2', [text('b')]),
    page('p3', []),
  ];

  it('one step per page with all field ids in order', () => {
    const steps = buildFlowSteps(pages, 'multipage');
    expect(steps).toEqual([
      { key: 'p1', pageId: 'p1', fieldIds: ['a', 'r'], kind: 'page' },
      { key: 'p2', pageId: 'p2', fieldIds: ['b'], kind: 'page' },
      { key: 'p3', pageId: 'p3', fieldIds: [], kind: 'page' },
    ]);
  });

  it('drops hidden pages', () => {
    expect(keys(buildFlowSteps(pages, 'multipage', { hiddenPageIds: set('p2') }))).toEqual([
      'p1',
      'p3',
    ]);
  });

  it('keeps empty pages and pages with logic-hidden fields but no hidden-type field', () => {
    const steps = buildFlowSteps(pages, 'multipage', { hiddenFieldIds: set('b') });
    expect(keys(steps)).toEqual(['p1', 'p2', 'p3']);
  });

  it('drops a page with only HIDDEN_FIELD fields', () => {
    const p = [page('p1', [text('a')]), page('h', [hiddenType('x'), hiddenType('y')])];
    expect(keys(buildFlowSteps(p, 'multipage'))).toEqual(['p1']);
  });

  it('ignores deleted fields and grids when judging a hidden-only page', () => {
    const p = [
      page('h', [hiddenType('x'), grid('g'), text('gone', { deleted: true })]),
      page('k', [hiddenType('x2'), text('t')]),
    ];
    expect(keys(buildFlowSteps(p, 'multipage'))).toEqual(['k']);
  });

  it('drops a page with a hidden-type field when all other fields are logic-hidden', () => {
    const p = [page('h', [hiddenType('x'), text('t')]), page('z', [text('u')])];
    expect(keys(buildFlowSteps(p, 'multipage', { hiddenFieldIds: set('t') }))).toEqual(['z']);
    expect(keys(buildFlowSteps(p, 'multipage'))).toEqual(['h', 'z']);
  });
});

describe('buildFlowSteps cards', () => {
  it('one question step per fillable field', () => {
    const steps = buildFlowSteps([page('p', [text('a'), text('b')])], 'cards');
    expect(steps).toEqual([
      { key: 'p::a', pageId: 'p', fieldIds: ['a'], kind: 'question' },
      { key: 'p::b', pageId: 'p', fieldIds: ['b'], kind: 'question' },
    ]);
  });

  it('a grid and its children are one step, children in column order', () => {
    const p = page('p', [
      text('before'),
      grid('g'),
      inGrid(text('c1'), 'g', 1),
      inGrid(text('c0'), 'g', 0),
      text('after'),
    ]);
    const steps = buildFlowSteps([p], 'cards');
    expect(steps.map((s) => [s.key, s.kind, s.fieldIds])).toEqual([
      ['p::before', 'question', ['before']],
      ['p::g', 'grid', ['g', 'c0', 'c1']],
      ['p::after', 'question', ['after']],
    ]);
  });

  it('drops a grid whose children are all hidden, keeps it when one is visible', () => {
    const p = page('p', [grid('g'), inGrid(text('c0'), 'g'), inGrid(text('c1'), 'g', 1)]);
    expect(buildFlowSteps([p], 'cards', { hiddenFieldIds: set('c0', 'c1') })).toEqual([]);
    const some = buildFlowSteps([p], 'cards', { hiddenFieldIds: set('c0') });
    expect(some[0].fieldIds).toEqual(['g', 'c1']);
  });

  it('skips deleted fields and deleted grid children', () => {
    const p = page('p', [
      text('a', { deleted: true }),
      grid('g'),
      inGrid(text('c', { deleted: true }), 'g'),
      text('b'),
    ]);
    expect(keys(buildFlowSteps([p], 'cards'))).toEqual(['p::b']);
  });

  it('never creates a step for HIDDEN_FIELD', () => {
    const p = page('p', [hiddenType('h'), text('a')]);
    expect(keys(buildFlowSteps([p], 'cards'))).toEqual(['p::a']);
  });

  it('prepends consecutive rich text as preamble; anchor stays the question', () => {
    const p = page('p', [rich('r1'), rich('r2'), text('a'), rich('r3'), text('b')]);
    const steps = buildFlowSteps([p], 'cards');
    expect(steps.map((s) => [s.key, s.fieldIds])).toEqual([
      ['p::a', ['r1', 'r2', 'a']],
      ['p::b', ['r3', 'b']],
    ]);
  });

  it('preamble attaches to a grid step', () => {
    const p = page('p', [rich('r'), grid('g'), inGrid(text('c'), 'g')]);
    const [step] = buildFlowSteps([p], 'cards');
    expect(step).toMatchObject({ key: 'p::g', kind: 'grid', fieldIds: ['r', 'g', 'c'] });
  });

  it('trailing rich text becomes one statement anchored on the first', () => {
    const p = page('p', [text('a'), rich('r1'), rich('r2')]);
    const steps = buildFlowSteps([p], 'cards');
    expect(steps[1]).toEqual({
      key: 'p::r1',
      pageId: 'p',
      fieldIds: ['r1', 'r2'],
      kind: 'statement',
    });
  });

  it('a page of only rich text is a single statement', () => {
    const steps = buildFlowSteps([page('p', [rich('r')])], 'cards');
    expect(steps.map((s) => s.kind)).toEqual(['statement']);
  });

  it('preamble does not cross pages', () => {
    const steps = buildFlowSteps([page('p1', [rich('r')]), page('p2', [text('a')])], 'cards');
    expect(steps.map((s) => [s.key, s.kind])).toEqual([
      ['p1::r', 'statement'],
      ['p2::a', 'question'],
    ]);
  });

  it('hidden question hands its preamble to the next question', () => {
    const p = page('p', [rich('r'), text('a'), text('b')]);
    const steps = buildFlowSteps([p], 'cards', { hiddenFieldIds: set('a') });
    expect(steps.map((s) => [s.key, s.fieldIds])).toEqual([['p::b', ['r', 'b']]]);
  });

  it('hidden last question turns its preamble into a statement', () => {
    const p = page('p', [text('a'), rich('r'), text('b')]);
    const steps = buildFlowSteps([p], 'cards', { hiddenFieldIds: set('b') });
    expect(steps.map((s) => [s.key, s.kind])).toEqual([
      ['p::a', 'question'],
      ['p::r', 'statement'],
    ]);
  });

  it('hidden rich text is excluded', () => {
    const p = page('p', [rich('r'), text('a')]);
    const steps = buildFlowSteps([p], 'cards', { hiddenFieldIds: set('r') });
    expect(steps[0].fieldIds).toEqual(['a']);
  });

  it('drops hidden pages and empty pages', () => {
    const pages = [page('p1', [text('a')]), page('empty', []), page('p3', [text('c')])];
    expect(keys(buildFlowSteps(pages, 'cards', { hiddenPageIds: set('p1') }))).toEqual(['p3::c']);
    expect(keys(buildFlowSteps(pages, 'cards'))).toEqual(['p1::a', 'p3::c']);
  });

  it('a page with only hidden-type fields produces nothing', () => {
    expect(buildFlowSteps([page('p', [hiddenType('h')])], 'cards')).toEqual([]);
  });
});

describe('reconcileStepIndex', () => {
  const pages = [page('p', [text('a'), text('b'), text('c'), text('d')])];
  const all = buildFlowSteps(pages, 'cards');

  it('returns 0 for undefined key or no visible steps', () => {
    expect(reconcileStepIndex(all, all, undefined)).toBe(0);
    expect(reconcileStepIndex([], all, 'p::a')).toBe(0);
  });

  it('follows the step when it shifts position', () => {
    const visible = buildFlowSteps(pages, 'cards', { hiddenFieldIds: set('a', 'b') });
    expect(reconcileStepIndex(visible, all, 'p::c')).toBe(0);
    expect(reconcileStepIndex(visible, all, 'p::d')).toBe(1);
  });

  it('falls back to the nearest previous visible step when the current is hidden', () => {
    const visible = buildFlowSteps(pages, 'cards', { hiddenFieldIds: set('c') });
    expect(reconcileStepIndex(visible, all, 'p::c')).toBe(1); // b
  });

  it('falls back to 0 when nothing before is visible', () => {
    const visible = buildFlowSteps(pages, 'cards', { hiddenFieldIds: set('a', 'b') });
    expect(reconcileStepIndex(visible, all, 'p::a')).toBe(0);
  });

  it('unknown key lands on the first step', () => {
    expect(reconcileStepIndex(all, all, 'nope')).toBe(0);
  });

  it('moves to the card now showing a statement when its question is revealed again', () => {
    // Logic hid q, so rich text r was its own statement step p::r; revealing q folds r into p::q
    const ps = [page('p0', [text('a')]), page('p', [rich('r'), text('q'), text('q2')])];
    const allCards = buildFlowSteps(ps, 'cards');
    expect(keys(allCards)).not.toContain('p::r');
    const whileHidden = buildFlowSteps(ps, 'cards', { hiddenFieldIds: set('q', 'q2') });
    expect(keys(whileHidden)).toContain('p::r');
    expect(reconcileStepIndex(allCards, allCards, 'p::r', ps)).toBe(1); // p::q, not the first card
  });

  it('places a vanished statement by page and field order when no card shows its text', () => {
    const ps = [page('p0', [text('a')]), page('p', [rich('r'), text('q')]), page('p2', [text('z')])];
    const allCards = buildFlowSteps(ps, 'cards');
    // r and q are both hidden now: land on the last visible card before r (p0::a), not p2
    const visible = buildFlowSteps(ps, 'cards', { hiddenFieldIds: set('r', 'q') });
    expect(reconcileStepIndex(visible, allCards, 'p::r', ps)).toBe(0);
    expect(keys(visible)[0]).toBe('p0::a');
  });

  it('ranks a visible statement by its position, not as if it came first', () => {
    // [a, b, r, c] with b and c hidden: visible [p::a, p::r]; reconciling the hidden b lands on a
    const ps = [page('p', [text('a'), text('b'), rich('r'), text('c')])];
    const allCards = buildFlowSteps(ps, 'cards');
    const visible = buildFlowSteps(ps, 'cards', { hiddenFieldIds: set('b', 'c') });
    expect(keys(visible)).toEqual(['p::a', 'p::r']);
    expect(reconcileStepIndex(visible, allCards, 'p::b', ps)).toBe(0);
  });

  it('keeps the old behaviour when pages are not passed', () => {
    const ps = [page('p0', [text('a')]), page('p', [rich('r'), text('q')])];
    const allCards = buildFlowSteps(ps, 'cards');
    expect(reconcileStepIndex(allCards, allCards, 'p::r')).toBe(0);
  });

  it('works for multipage when a page gets hidden', () => {
    const mp = [page('p1', [text('a')]), page('p2', [text('b')]), page('p3', [text('c')])];
    const allMp = buildFlowSteps(mp, 'multipage');
    const visible = buildFlowSteps(mp, 'multipage', { hiddenPageIds: set('p2') });
    expect(reconcileStepIndex(visible, allMp, 'p2')).toBe(0);
    expect(reconcileStepIndex(visible, allMp, 'p3')).toBe(1);
  });
});

describe('resolveResumeKey', () => {
  const pages = [
    page('p1', [text('a'), text('b')]),
    page('empty', []),
    page('p3', [text('c')]),
    page('p4', [hiddenType('h')]),
  ];

  it('never returns a page that is not a step in the selected flow', () => {
    // p4 holds only a hidden field, so classic mode skips it and there is no later page
    expect(resolveResumeKey(pages, 'multipage', 'p4')).toBeUndefined();
    expect(resolveResumeKey(pages, 'multipage', 'p4::old')).toBeUndefined();
    expect(resolveResumeKey(pages, 'multipage', 'p1::a')).toBe('p1');
  });

  it('returns nothing for empty or unknown input', () => {
    expect(resolveResumeKey(pages, 'cards', undefined)).toBeUndefined();
    expect(resolveResumeKey(pages, 'cards', null)).toBeUndefined();
    expect(resolveResumeKey(pages, 'cards', '')).toBeUndefined();
    expect(resolveResumeKey(pages, 'cards', 'nope')).toBeUndefined();
    expect(resolveResumeKey(pages, 'multipage', 'nope::x')).toBeUndefined();
  });

  it('keeps a valid step key', () => {
    expect(resolveResumeKey(pages, 'cards', 'p1::b')).toBe('p1::b');
    expect(resolveResumeKey(pages, 'multipage', 'p3')).toBe('p3');
  });

  it('cards: page id maps to the first card of that page', () => {
    expect(resolveResumeKey(pages, 'cards', 'p1')).toBe('p1::a');
  });

  it('cards: page without steps maps to the next page that has one', () => {
    expect(resolveResumeKey(pages, 'cards', 'empty')).toBe('p3::c');
  });

  it('cards: last page without steps and nothing after gives undefined', () => {
    expect(resolveResumeKey(pages, 'cards', 'p4')).toBeUndefined();
  });

  it('cards: deleted anchor falls back to the page start', () => {
    expect(resolveResumeKey(pages, 'cards', 'p1::gone')).toBe('p1::a');
  });

  it('multipage: step key maps to its page', () => {
    expect(resolveResumeKey(pages, 'multipage', 'p1::b')).toBe('p1');
    expect(resolveResumeKey(pages, 'multipage', 'p3::zzz')).toBe('p3');
  });
});

describe('stepProgress', () => {
  const mk = (kinds: FlowStep['kind'][]): FlowStep[] =>
    kinds.map((kind, i) => ({ key: `k${i}`, pageId: 'p', fieldIds: [], kind }));

  it('counts questions and grids', () => {
    expect(stepProgress(mk(['question', 'grid', 'question', 'question']), 1)).toEqual({
      position: 2,
      total: 4,
      percent: 50,
    });
  });

  it('statements do not count toward total and sit at the previous question', () => {
    const steps = mk(['question', 'statement', 'question']);
    expect(stepProgress(steps, 1)).toEqual({ position: 1, total: 2, percent: 50 });
    expect(stepProgress(steps, 2)).toEqual({ position: 2, total: 2, percent: 100 });
  });

  it('leading statement is position 0', () => {
    expect(stepProgress(mk(['statement', 'question']), 0)).toEqual({
      position: 0,
      total: 1,
      percent: 0,
    });
  });

  it('empty list is zero', () => {
    expect(stepProgress([], 0)).toEqual({ position: 0, total: 0, percent: 0 });
  });

  it('multipage steps all count', () => {
    expect(stepProgress(mk(['page', 'page', 'page']), 0)).toEqual({
      position: 1,
      total: 3,
      percent: 33,
    });
  });

  it('clamps an out-of-range index', () => {
    expect(stepProgress(mk(['question', 'question']), 9).position).toBe(2);
  });
});

describe('findFirstInvalidStep', () => {
  const pages = [
    page('p1', [rich('r'), text('a'), grid('g'), inGrid(text('c1'), 'g', 1), inGrid(text('c0'), 'g')]),
    page('p2', [hiddenType('h'), text('b', { deleted: true }), text('d')]),
  ];
  const steps = buildFlowSteps(pages, 'cards');

  it('returns null when everything is valid', () => {
    expect(findFirstInvalidStep(pages, steps, () => false)).toBeNull();
  });

  it('finds the first invalid in step then field order', () => {
    const invalid = set('c1', 'd');
    expect(findFirstInvalidStep(pages, steps, (_p, f) => invalid.has(f))).toEqual({
      stepKey: 'p1::g',
      fieldId: 'c1',
    });
  });

  it('within a grid step follows column order', () => {
    const invalid = set('c0', 'c1');
    expect(findFirstInvalidStep(pages, steps, (_p, f) => invalid.has(f))?.fieldId).toBe('c0');
  });

  it('never asks about rich text, grids, hidden-type or deleted fields', () => {
    const asked: string[] = [];
    findFirstInvalidStep(pages, buildFlowSteps(pages, 'multipage'), (_p, f) => {
      asked.push(f);
      return false;
    });
    expect(asked).toEqual(['a', 'c1', 'c0', 'd']);
  });

  it('passes the owning page id and works on multipage steps', () => {
    const mp = buildFlowSteps(pages, 'multipage');
    expect(findFirstInvalidStep(pages, mp, (_p, f) => f === 'd')).toEqual({
      stepKey: 'p2',
      fieldId: 'd',
    });
  });

  it('only visits the steps it is given (visible set)', () => {
    const visible = buildFlowSteps(pages, 'cards', { hiddenFieldIds: set('a') });
    const asked: string[] = [];
    findFirstInvalidStep(pages, visible, (_p, f) => (asked.push(f), false));
    expect(asked).not.toContain('a');
  });
});
