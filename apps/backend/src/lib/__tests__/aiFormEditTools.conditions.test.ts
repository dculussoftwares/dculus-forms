// Existing conditional logic tools: listConditionRules + proposeConditionChange.
import { describe, it, expect, vi } from 'vitest';
import type { ConditionalRule } from '@dculus/types';
import { createFormEditTools, describeConditionRule } from '../aiFormEditTools.js';

vi.mock('../prisma.js', () => ({ prisma: { formPlugin: { findMany: vi.fn(), findFirst: vi.fn() } } }));

const RULES: ConditionalRule[] = [
  {
    id: 'r-phone',
    enabled: true,
    combinator: 'all',
    terms: [{ fieldId: 'contact', operator: 'equals', value: 'Phone' }],
    actions: [{ type: 'showField', fieldIds: ['phone'] }],
  },
  {
    // "SMS" was removed from the options, so this rule can never match
    id: 'r-stale',
    enabled: true,
    combinator: 'all',
    terms: [{ fieldId: 'contact', operator: 'equals', value: 'SMS' }],
    actions: [{ type: 'hidePage', pageId: 'page-2' }],
  },
  {
    // Its trigger question was deleted, and it is the only rule that shows "Notes"
    id: 'r-dead',
    enabled: true,
    combinator: 'all',
    terms: [{ fieldId: 'deleted-field', operator: 'isFilled' }],
    actions: [{ type: 'showField', fieldIds: ['notes'] }],
  },
  {
    id: 'r-off',
    enabled: false,
    combinator: 'any',
    terms: [{ fieldId: 'contact', operator: 'isEmpty' }],
    actions: [{ type: 'requireField', fieldIds: ['notes'] }],
  },
  {
    // Targets a grid group (a layout field the AI never sees), which is not a broken reference
    id: 'r-grid',
    enabled: true,
    combinator: 'all',
    terms: [{ fieldId: 'contact', operator: 'isFilled' }],
    actions: [{ type: 'showField', fieldIds: ['grid-1'] }],
  },
];

const schema = {
  pages: [
    {
      id: 'page-1',
      title: 'Contact',
      fields: [
        { id: 'contact', type: 'radio_field', label: 'Contact method', options: ['Email', 'Phone'] },
        { id: 'phone', type: 'text_input_field', label: 'Phone' },
        { id: 'notes', type: 'text_area_field', label: 'Notes' },
        { id: 'age', type: 'number_field', label: 'Age' },
        { id: 'when', type: 'date_field', label: 'Visit date' },
      ],
      layoutFields: [{ id: 'grid-1', type: 'grid_field' }],
    },
    { id: 'page-2', title: 'Feedback', fields: [{ id: 'comments', type: 'text_area_field', label: 'Comments' }] },
  ],
  conditions: RULES,
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tools = (s: any = schema, opts: Record<string, unknown> = {}) => createFormEditTools(s, { toolTier: 'full', ...opts }) as any;
const run = (tool: any, input: unknown) => tool.execute!(input, { messages: [], toolCallId: 't' });

describe('existing-logic tool gating', () => {
  it('offers both tools on the full tier when rules exist', () => {
    const keys = Object.keys(tools());
    expect(keys).toContain('listConditionRules');
    expect(keys).toContain('proposeConditionChange');
  });

  it('offers listConditionRules but no change tool when the form has no rules', () => {
    const keys = Object.keys(tools({ ...schema, conditions: undefined }));
    expect(keys).toContain('listConditionRules');
    expect(keys).not.toContain('proposeConditionChange');
  });

  it('keeps both tools off the core and minimal tiers', () => {
    for (const toolTier of ['core', 'minimal']) {
      const keys = Object.keys(tools(schema, { toolTier }));
      expect(keys).not.toContain('listConditionRules');
      expect(keys).not.toContain('proposeConditionChange');
    }
  });
});

describe('describeConditionRule', () => {
  it('uses labels, page titles and the resting state of the target', () => {
    expect(describeConditionRule(RULES[0], schema)).toBe(
      'If "Contact method" is "Phone" then show "Phone" (hidden until this matches)'
    );
    expect(describeConditionRule(RULES[1], schema)).toBe(
      'If "Contact method" is "SMS" then hide page "Feedback" (shown until this matches)'
    );
    expect(describeConditionRule(RULES[2], schema)).toContain('[deleted question] is filled');
  });
});

describe('listConditionRules', () => {
  it('lists every rule with its state, summary and the Logic tab problems', async () => {
    const result = await run(tools().listConditionRules, {});
    expect(result.summary).toBe('5 rules (1 off, 2 with problems)');
    const byId = Object.fromEntries(result.rules.map((rule: any) => [rule.id, rule]));

    expect(byId['r-phone']).toMatchObject({ enabled: true, problems: [] });
    expect(byId['r-phone']).not.toHaveProperty('suggestedFix');
    expect(byId['r-off'].enabled).toBe(false);
    expect(byId['r-grid'].problems).toEqual([]); // grid target is live, not "deleted"
    expect(byId['r-grid'].rule).toContain('a group of questions');

    expect(byId['r-stale'].problems).toEqual([
      'checks for "SMS", which is no longer an option of "Contact method"',
    ]);
    expect(byId['r-dead'].problems).toEqual(
      expect.arrayContaining([
        'uses a question that was deleted',
        expect.stringContaining('"Notes" can never be shown'),
      ])
    );
    expect(byId['r-dead'].suggestedFix).toMatch(/^delete/);
  });

  it('reports an empty list for a form without rules', async () => {
    const result = await run(tools({ ...schema, conditions: undefined }).listConditionRules, {});
    expect(result).toEqual({ summary: '0 rules (0 off, 0 with problems)', rules: [] });
  });
});

describe('proposeConditionChange', () => {
  it('proposes disabling an enabled rule without changing anything', async () => {
    const result = await run(tools().proposeConditionChange, { ruleId: 'r-phone', action: 'disable', rationale: 'Asked to turn it off' });
    expect(result).toEqual({
      type: 'PROPOSE_CONDITION_CHANGE',
      action: 'disable',
      ruleId: 'r-phone',
      ruleSummary: 'If "Contact method" is "Phone" then show "Phone" (hidden until this matches)',
      rationale: 'Asked to turn it off',
    });
  });

  it('refuses no-op enable/disable and unknown rules', async () => {
    const t = tools();
    expect((await run(t.proposeConditionChange, { ruleId: 'r-off', action: 'disable', rationale: 'x' })).error).toMatch(/already off/);
    expect((await run(t.proposeConditionChange, { ruleId: 'r-phone', action: 'enable', rationale: 'x' })).error).toMatch(/already on/);
    expect((await run(t.proposeConditionChange, { ruleId: 'nope', action: 'delete', rationale: 'x' })).error).toMatch(/listConditionRules/);
  });

  it('proposes enabling and deleting', async () => {
    const t = tools();
    expect(await run(t.proposeConditionChange, { ruleId: 'r-off', action: 'enable', rationale: 'x' })).toMatchObject({ type: 'PROPOSE_CONDITION_CHANGE', action: 'enable', ruleId: 'r-off' });
    expect(await run(t.proposeConditionChange, { ruleId: 'r-dead', action: 'delete', rationale: 'x' })).toMatchObject({ action: 'delete', ruleId: 'r-dead' });
  });

  it('replaces a rule in place with the same validation as upsertConditionRule', async () => {
    const result = await run(tools().proposeConditionChange, {
      ruleId: 'r-stale',
      action: 'replace',
      rule: {
        combinator: 'all',
        terms: [{ field: 'Contact method', operator: 'equals', value: 'email' }],
        actions: [{ type: 'setPageVisibility', page: 'Feedback', defaultState: 'visible' }],
      },
      rationale: 'SMS is no longer an option; Email is the closest match.',
    });
    expect(result).toMatchObject({
      type: 'PROPOSE_CONDITION_CHANGE',
      action: 'replace',
      ruleId: 'r-stale',
      rule: {
        id: 'r-stale', // keeps its id
        enabled: true,
        terms: [{ fieldId: 'contact', operator: 'equals', value: 'Email' }], // option text resolved
        actions: [{ type: 'hidePage', pageId: 'page-2' }],
      },
      newRuleSummary: 'If "Contact method" is "Email" then hide page "Feedback" (shown until this matches)',
    });
  });

  it('keeps a disabled rule disabled when replacing it', async () => {
    const result = await run(tools().proposeConditionChange, {
      ruleId: 'r-off',
      action: 'replace',
      rule: { combinator: 'any', terms: [{ field: 'Contact method', operator: 'isFilled' }], actions: [{ type: 'requireField', fields: ['Notes'] }] },
      rationale: 'x',
    });
    expect(result.rule.enabled).toBe(false);
  });

  it('rejects an invalid or missing replacement, and an identical one', async () => {
    const t = tools();
    expect((await run(t.proposeConditionChange, { ruleId: 'r-stale', action: 'replace', rationale: 'x' })).error).toMatch(/needs the complete corrected rule/);
    const invalid = await run(t.proposeConditionChange, {
      ruleId: 'r-stale',
      action: 'replace',
      rule: { combinator: 'all', terms: [{ field: 'Contact method', operator: 'equals', value: 'Fax' }], actions: [{ type: 'requireField', fields: ['Notes'] }] },
      rationale: 'x',
    });
    expect(invalid.error).toMatch(/not one of the options/);
    const same = await run(t.proposeConditionChange, {
      ruleId: 'r-phone',
      action: 'replace',
      rule: { combinator: 'all', terms: [{ field: 'Contact method', operator: 'equals', value: 'Phone' }], actions: [{ type: 'setFieldVisibility', fields: ['Phone'], defaultState: 'hidden' }] },
      rationale: 'x',
    });
    expect(same.error).toMatch(/identical/);
  });
});

describe('upsertConditionRule skipToPage targets', () => {
  const skip = (page: string) => ({
    combinator: 'all',
    terms: [{ field: 'Contact method', operator: 'equals', value: 'Email' }],
    actions: [{ type: 'skipToPage', page }],
    rationale: 'test',
  });

  it('resolves "last page" to the final existing page', async () => {
    const result = await run(tools().upsertConditionRule, skip('Last Page'));
    expect(result.type).toBe('PROPOSE_CONDITION_RULE');
    expect(result.rule.actions).toEqual([{ type: 'skipToPage', pageId: 'page-2' }]);
  });

  it('rejects a skip to the trigger page instead of accepting a rule that never fires', async () => {
    const result = await run(tools().upsertConditionRule, skip('Contact'));
    expect(result.error).toMatch(/only go forward/);
  });

  it('tells the model not to add a page when the target does not exist', async () => {
    const result = await run(tools().upsertConditionRule, skip('Thank you'));
    expect(result.error).toMatch(/Do not add a page/);
  });
});

describe('upsertConditionRule between + skipToEnd', () => {
  const between = (field: string, value: unknown, valueTo: unknown, operator = 'between') => ({
    combinator: 'all',
    terms: [{ field, operator, value, valueTo }],
    actions: [{ type: 'skipToEnd' }],
    rationale: 'test',
  });

  it('builds an inclusive numeric range and an end-of-form skip', async () => {
    const result = await run(tools().upsertConditionRule, between('Age', '18', 65));
    expect(result.type).toBe('PROPOSE_CONDITION_RULE');
    expect(result.rule.terms).toEqual([{ fieldId: 'age', operator: 'between', value: 18, valueTo: 65 }]);
    expect(result.rule.actions).toEqual([{ type: 'skipToEnd' }]);
  });

  it('builds a date range', async () => {
    const result = await run(tools().upsertConditionRule, between('Visit date', '2025-01-01', '2025-12-31'));
    expect(result.rule.terms[0]).toMatchObject({ operator: 'between', value: '2025-01-01', valueTo: '2025-12-31' });
  });

  it('requires both bounds and valid formats', async () => {
    expect((await run(tools().upsertConditionRule, between('Age', 18, undefined))).error).toMatch(/both a lower bound/);
    expect((await run(tools().upsertConditionRule, between('Age', 18, 'abc'))).error).toMatch(/not a valid number/);
    expect((await run(tools().upsertConditionRule, between('Visit date', '2025-01-01', 'soon'))).error).toMatch(/YYYY-MM-DD/);
  });

  it('refuses between on a field that cannot compare ranges', async () => {
    const result = await run(tools().upsertConditionRule, between('Notes', 1, 2));
    expect(result.error).toMatch(/not valid for the Notes field/);
  });

  it('offers at least / at most on numbers and drops a stray valueTo elsewhere', async () => {
    const result = await run(tools().upsertConditionRule, between('Age', 18, 99, 'greaterThanOrEqual'));
    expect(result.rule.terms).toEqual([{ fieldId: 'age', operator: 'greaterThanOrEqual', value: 18 }]);
  });

  it('describes both in plain words', () => {
    const text = describeConditionRule(
      {
        id: 'x', enabled: true, combinator: 'all',
        terms: [{ fieldId: 'age', operator: 'between', value: 18, valueTo: 65 }],
        actions: [{ type: 'skipToEnd' }],
      },
      schema
    );
    expect(text).toContain('"Age" is between "18" and "65" (inclusive)');
    expect(text).toContain('skip to the end of the form');
  });
});

describe('edits that claim a change', () => {
  it('fails updateFields for ids that are not in the form', async () => {
    const result = await run(tools().updateFields, { fieldIds: ['nope'], updates: { label: 'Renamed' } });
    expect(result.error).toMatch(/Unknown field ids: nope/);
    expect(result.type).toBeUndefined();
  });

  it('fails renamePage for a page that does not exist', async () => {
    const result = await run(tools().renamePage, { pageId: 'nope', newTitle: 'X' });
    expect(result.error).toMatch(/not found/);
  });
});
