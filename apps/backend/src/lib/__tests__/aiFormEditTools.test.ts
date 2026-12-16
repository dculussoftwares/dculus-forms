// apps/backend/src/lib/__tests__/aiFormEditTools.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FieldType } from '@dculus/types';
import { createFormEditTools, resolveMatrixConditionLabels } from '../aiFormEditTools.js';
import { prisma } from '../prisma.js';

vi.mock('../prisma.js', () => ({
  prisma: {
    formPlugin: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
    },
  },
}));

const mockSchema = {
  pages: [
    {
      id: 'page-1',
      fields: [
        { id: 'f-1', type: 'TEXT_INPUT_FIELD', label: 'Name', required: true, placeholder: 'Enter name', hint: '', options: null },
        { id: 'f-2', type: 'SELECT_FIELD', label: 'Country', required: false, placeholder: '', hint: 'Pick one', options: ['USA', 'UK'] },
      ],
    },
    {
      id: 'page-2',
      fields: [
        { id: 'f-3', type: 'EMAIL_FIELD', label: 'Email', required: true, placeholder: '', hint: '', options: null },
      ],
    },
  ],
};

// Helper: always returns the full tool set (toolTier: 'full').
// Cast as any to avoid TS union type errors from conditional tool inclusion.
// Accepts any schema shape — test schemas don't need all optional field properties.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const makeFullTools = (schema: any = mockSchema, opts: Record<string, unknown> = {}) =>
  createFormEditTools(schema, { toolTier: 'full', ...opts }) as any;


describe('createFormEditTools', () => {
  it('returns all tools when toolTier is full (read tools included)', () => {
    const tools = createFormEditTools(mockSchema, { toolTier: 'full' });
    const keys = Object.keys(tools);
    // All 14 tools should be present (order doesn't matter for functionality)
    expect(keys).toContain('listFields');
    expect(keys).toContain('getField');
    expect(keys).toContain('addField');
    expect(keys).toContain('updateFields');
    expect(keys).toContain('removeFields');
    expect(keys).toContain('reorder');
    expect(keys).toContain('updateLayout');
    expect(keys).toContain('renamePage');
    expect(keys).toContain('addPage');
    expect(keys).toContain('removePage');
    expect(keys).toContain('navigateToPage');
    expect(keys).toContain('relocateField');
    expect(keys).toContain('proposeValidation');
    expect(keys).toContain('proposeFieldTypeChange');
    expect(keys).toContain('upsertConditionRule');
    expect(keys).toContain('updateFieldsBatch');
    // Non-owners get a refusing proposePlugin (see the plugin gating tests)
    expect(keys).toContain('proposePlugin');
    // Layout: rich text (core + full) and grid tools (full only)
    for (const name of ['addRichText', 'updateRichText', 'createGrid', 'placeFieldsInGrid', 'removeFromGrid']) {
      expect(keys).toContain(name);
    }
    expect(keys).toContain('applyBrandKit');
    expect(keys).toContain('proposeSettingsChange');
    expect(keys).toHaveLength(29); // + listConditionRules (fields exist)
  });

  it('returns full tools when includeReadTools is explicitly true', () => {
    const tools = createFormEditTools(mockSchema, { includeReadTools: true, toolTier: 'full' });
    expect(Object.keys(tools)).toContain('listFields');
    expect(Object.keys(tools)).toContain('getField');
    expect(Object.keys(tools)).toContain('removeFields');
    expect(Object.keys(tools)).toContain('proposeValidation');
  });

  it('omits listFields and getField when includeReadTools is false', () => {
    const tools = createFormEditTools(mockSchema, { includeReadTools: false, toolTier: 'full' });
    const keys = Object.keys(tools);
    expect(keys).not.toContain('listFields');
    expect(keys).not.toContain('getField');
    expect(keys).toContain('addField');
    expect(keys).toContain('removeFields');
    expect(keys).toContain('proposeValidation');
    expect(keys).toContain('proposeFieldTypeChange');
  });

  it('minimal tier includes only core CRUD tools', () => {
    const tools = createFormEditTools(mockSchema, { toolTier: 'minimal' });
    const keys = Object.keys(tools);
    expect(keys).toContain('addField');
    expect(keys).toContain('updateFields');
    expect(keys).toContain('addPage');
    expect(keys).toContain('navigateToPage');
    expect(keys).toContain('updateLayout');
    expect(keys).not.toContain('removeFields');
    expect(keys).not.toContain('relocateField');
    expect(keys).not.toContain('proposeValidation');
  });

  it('core tier excludes proposals and relocation', () => {
    const tools = createFormEditTools(mockSchema, { toolTier: 'core' });
    const keys = Object.keys(tools);
    expect(keys).toContain('removeFields');
    expect(keys).toContain('reorder');
    expect(keys).toContain('updateFieldsBatch');
    expect(keys).not.toContain('relocateField');
    expect(keys).not.toContain('proposeValidation');
    expect(keys).not.toContain('proposeFieldTypeChange');
  });
});

describe('listFields', () => {
  it('returns summary and compact page strings for all pages', async () => {
    const tools = makeFullTools();
    const result = await tools.listFields!.execute!({ pageId: undefined }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.summary).toBe('2 pages total');
    expect(result.pages).toHaveLength(2);
    // p1 line includes page number, id, and both fields
    expect(result.pages[0]).toMatch(/^p1 "Page 1" \[id:page-1\]:/);
    expect(result.pages[0]).toContain('f-1|text|"Name"|req');
    expect(result.pages[0]).toContain('f-2|select|"Country"|opt');
    // p2 line
    expect(result.pages[1]).toMatch(/^p2 "Page 2" \[id:page-2\]:/);
    expect(result.pages[1]).toContain('f-3|email|"Email"|req');
  });

  it('filters to a specific page and preserves correct page number', async () => {
    const tools = makeFullTools();
    const result = await tools.listFields!.execute!({ pageId: 'page-2' }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.pages).toHaveLength(1);
    // still shows p2 (absolute position) even when filtered
    expect(result.pages[0]).toMatch(/^p2 "Page 2" \[id:page-2\]:/);
    expect(result.pages[0]).toContain('f-3|email|"Email"|req');
  });

  it('returns empty summary for empty schema', async () => {
    const tools = makeFullTools({ pages: [] });
    const result = await tools.listFields!.execute!({ pageId: undefined }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.summary).toBe('0 pages total');
    expect(result.pages).toHaveLength(0);
  });

  it('marks page as (empty) when it has no fields', async () => {
    const tools = makeFullTools({ pages: [{ id: 'p1', title: 'Blank', fields: [] }] });
    const result = await tools.listFields!.execute!({ pageId: undefined }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.pages[0]).toContain('(empty)');
  });

  it('uses singular "page" when schema has exactly 1 page', async () => {
    const tools = makeFullTools({ pages: [{ id: 'p1', title: 'Only', fields: [] }] });
    const result = await tools.listFields!.execute!({ pageId: undefined }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.summary).toBe('1 page total');
  });

  it('falls back to "Page N" when page title is null', async () => {
    const tools = makeFullTools({ pages: [{ id: 'p1', title: null, fields: [] }] });
    const result = await tools.listFields!.execute!({ pageId: undefined }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.pages[0]).toContain('Page 1');
  });

  it('falls back to raw type when field type is not in TYPE_MAP', async () => {
    const tools = makeFullTools({ pages: [{ id: 'p1', title: 'T', fields: [
      { id: 'fx', type: 'unknown_custom_field', label: 'X', required: false },
    ] }] });
    const result = await tools.listFields!.execute!({ pageId: undefined }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.pages[0]).toContain('unknown_custom_field');
  });

  it('lists a grid layout field with its children marked by column', async () => {
    const tools = makeFullTools({ pages: [{ id: 'p1', title: 'T', fields: [
      { id: 'g1', type: FieldType.GRID_FIELD, columnWidths: [50, 50] },
      { id: 'f-1', type: 'TEXT_INPUT_FIELD', label: 'Name', required: true, gridId: 'g1', gridColumn: 0 },
      { id: 'f-2', type: 'EMAIL_FIELD', label: 'Email', required: false, gridId: 'g1', gridColumn: 1 },
    ] }] });
    const result = await tools.listFields!.execute!({ pageId: undefined }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.pages[0]).toBe('p1 "T" [id:p1]: g1|grid(2 cols: 50/50), f-1|text|"Name"|req@g1:1, f-2|email|"Email"|opt@g1:2');
  });
});

describe('getField', () => {
  it('returns full field details including pageId', async () => {
    const tools = makeFullTools();
    const result = await tools.getField!.execute!({ fieldId: 'f-2' }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({ id: 'f-2', type: 'SELECT_FIELD', label: 'Country', pageId: 'page-1', options: ['USA', 'UK'] });
  });

  it('returns null fallbacks for optional field properties', async () => {
    const tools = makeFullTools({ pages: [{
      id: 'px', title: 'X',
      fields: [{ id: 'fy', type: 'text', label: 'Y' }],
    }] });
    const result = await tools.getField!.execute!({ fieldId: 'fy' }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.required).toBe(false);
    expect(result.placeholder).toBeNull();
    expect(result.hint).toBeNull();
    expect(result.options).toBeNull();
    expect(result.validation).toBeNull();
  });

  it('returns error for unknown fieldId', async () => {
    const tools = makeFullTools();
    const result = await tools.getField!.execute!({ fieldId: 'unknown' }, { messages: [], toolCallId: 'test' });
    expect(result).toHaveProperty('error');
  });
});

describe('addField', () => {
  it('returns ADD_FIELD op with all inputs', async () => {
    const tools = makeFullTools();
    const result = await tools.addField.execute!({
      pageId: 'page-1', insertAfterFieldId: 'f-1', fieldType: 'text',
      label: 'Last Name', required: false, placeholder: null, options: null,
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual({ type: 'ADD_FIELD', pageId: 'page-1', insertAfterFieldId: 'f-1', fieldType: 'text', label: 'Last Name', required: false, placeholder: null, options: null });
  });

  it('ignores correctAnswers for a non-quiz field (no key, no reshuffle)', async () => {
    const tools = makeFullTools();
    const result: any = await tools.addField.execute!({
      pageId: 'page-1', insertAfterFieldId: null, fieldType: 'radio',
      label: 'Colour', required: false, placeholder: null,
      options: ['Red', 'Green', 'Blue'], correctAnswers: null,
    }, { messages: [], toolCallId: 'test' });
    expect(result.correctAnswers).toBeUndefined();
    expect(result.options).toEqual(['Red', 'Green', 'Blue']);
  });

  it('keys a quiz question and reshuffles its options', async () => {
    const tools = makeFullTools();
    const anyReordered = await Promise.all(
      Array.from({ length: 40 }).map(() =>
        tools.addField.execute!({
          pageId: 'page-1', insertAfterFieldId: null, fieldType: 'radio',
          label: 'Capital of France?', required: true, placeholder: null,
          options: ['Paris', 'Berlin', 'Rome', 'Madrid'], correctAnswers: ['Paris'],
        }, { messages: [], toolCallId: 'test' })
      )
    ).then((rs) => rs.some((r: any) => r.options.join('') !== 'ParisBerlinRomeMadrid'));

    const result: any = await tools.addField.execute!({
      pageId: 'page-1', insertAfterFieldId: null, fieldType: 'radio',
      label: 'Capital of France?', required: true, placeholder: null,
      options: ['Paris', 'Berlin', 'Rome', 'Madrid'], correctAnswers: ['Paris', 'Nope'],
    }, { messages: [], toolCallId: 'test' });

    expect(result.correctAnswers).toEqual(['Paris']); // hallucinated 'Nope' dropped
    expect([...result.options].sort()).toEqual(['Berlin', 'Madrid', 'Paris', 'Rome']);
    expect(anyReordered).toBe(true);
  });
});

describe('upsertConditionRule (proposal only)', () => {
  const schema = {
    pages: [{
      id: 'page-1', title: 'Details', fields: [
        { id: 'country', type: 'SELECT_FIELD', label: 'Country', options: ['India', 'USA'] },
        { id: 'gst', type: 'TEXT_INPUT_FIELD', label: 'GST field' },
        { id: 'heading', type: 'RICH_TEXT_FIELD', label: 'Information' },
      ],
    }],
  };

  it('resolves labels to ids and returns a pending condition proposal', async () => {
    const tools = makeFullTools(schema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'country', operator: 'equals', value: 'India' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'hidden' }],
      rationale: 'GST is only needed in India.',
    }, { messages: [], toolCallId: 'test' });

    expect(result).toMatchObject({
      type: 'PROPOSE_CONDITION_RULE',
      rule: {
        enabled: true,
        combinator: 'all',
        terms: [{ fieldId: 'country', operator: 'equals', value: 'India' }],
        actions: [{ type: 'showField', fieldIds: ['gst'] }],
      },
    });
  });

  it('defaultState "visible" resolves to a hideField action (not shown-verb driven)', async () => {
    const tools = makeFullTools(schema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Country', operator: 'equals', value: 'USA' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }],
      rationale: 'GST is normally shown; hide it for USA.',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({
      type: 'PROPOSE_CONDITION_RULE',
      rule: { actions: [{ type: 'hideField', fieldIds: ['gst'] }] },
    });
  });

  // Regression test for the "hide X unless P" inversion bug: a naive translation of
  // "Hide the GST field unless Country equals India" used to produce a hideField action
  // gated on "Country equals India" (backwards — GST would be visible by default and hidden
  // exactly when Country is India). The fix moves the show/hide-verb judgement out of the
  // model's hands entirely: the model states defaultState directly, and defaultState 'hidden'
  // always maps to showField regardless of which English verb ("hide"/"show"/"unless") appeared
  // in the description that produced it.
  it('"hide unless" phrasing maps to defaultState hidden -> showField, not hideField', async () => {
    const tools = makeFullTools(schema);
    // A correct translation of "Hide the GST field unless Country equals India" states the terms
    // exactly as given (Country equals India, unmodified) and defaultState 'hidden' (GST starts
    // hidden; the "unless" clause is what the defaultState choice encodes, not an inverted term).
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Country', operator: 'equals', value: 'India' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'hidden' }],
      rationale: 'Hide GST unless Country is India (hidden by default, shown only for India).',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({
      type: 'PROPOSE_CONDITION_RULE',
      rule: {
        terms: [{ fieldId: 'country', operator: 'equals', value: 'India' }],
        actions: [{ type: 'showField', fieldIds: ['gst'] }],
      },
    });
  });

  it('rejects an operator that is invalid for the trigger field', async () => {
    const tools = makeFullTools(schema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all', terms: [{ field: 'Country', operator: 'contains', value: 'India' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }], rationale: 'Invalid',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining('not valid') }));
  });

  it('rejects hidden/display-only fields as triggers with a helpful message', async () => {
    const tools = makeFullTools(schema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all', terms: [{ field: 'Information', operator: 'isFilled' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }], rationale: 'Invalid',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining('display-only') }));
  });

  it('rejects unknown fields with a helpful message', async () => {
    const tools = makeFullTools(schema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all', terms: [{ field: 'Missing field', operator: 'isFilled' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }], rationale: 'Invalid',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining("couldn't find") }));
  });

  it('resolves trigger field by direct id (not label)', async () => {
    const tools = makeFullTools(schema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'any',
      terms: [{ field: 'country', operator: 'equals', value: 'USA' }],
      actions: [{ type: 'setFieldVisibility', fields: ['gst'], defaultState: 'visible' }],
      rationale: 'Hide GST for USA.',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({ type: 'PROPOSE_CONDITION_RULE', rule: { combinator: 'any' } });
  });

  it('rejects unknown action target field', async () => {
    const tools = makeFullTools(schema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Country', operator: 'equals', value: 'India' }],
      actions: [{ type: 'setFieldVisibility', fields: ['Nonexistent field'], defaultState: 'hidden' }],
      rationale: 'Test',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining("couldn't find") }));
  });

  it('handles page actions (showPage/hidePage via setPageVisibility, and skipToPage) by page title', async () => {
    const multiPageSchema = {
      pages: [
        { id: 'p1', title: 'Page One', fields: [
          { id: 'f1', type: 'SELECT_FIELD', label: 'Choice', options: ['Yes', 'No'] },
        ]},
        { id: 'p2', title: 'Page Two', fields: [] },
      ],
    };
    const tools = makeFullTools(multiPageSchema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Choice', operator: 'equals', value: 'Yes' }],
      actions: [{ type: 'skipToPage', page: 'Page Two' }],
      rationale: 'Skip to page two when Yes.',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({
      type: 'PROPOSE_CONDITION_RULE',
      rule: { actions: [{ type: 'skipToPage', pageId: 'p2' }] },
    });
  });

  it('resolves skipToField to a stored fieldId action', async () => {
    const schema = {
      pages: [
        { id: 'p1', title: 'One', fields: [
          { id: 'f1', type: 'SELECT_FIELD', label: 'Choice', options: ['Yes', 'No'] },
          { id: 'f2', type: 'TEXT_INPUT_FIELD', label: 'Middle' },
          { id: 'f3', type: 'TEXT_INPUT_FIELD', label: 'Target' },
        ]},
      ],
    };
    const tools = makeFullTools(schema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Choice', operator: 'equals', value: 'Yes' }],
      actions: [{ type: 'skipToField', field: 'Target' }],
      rationale: 'Skip ahead.',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({
      type: 'PROPOSE_CONDITION_RULE',
      rule: { actions: [{ type: 'skipToField', fieldId: 'f3' }] },
    });
    const missing = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Choice', operator: 'equals', value: 'Yes' }],
      actions: [{ type: 'skipToField', field: 'Nope' }],
      rationale: 'x',
    }, { messages: [], toolCallId: 'test' });
    expect(missing).toEqual(expect.objectContaining({ error: expect.stringContaining("couldn't find") }));
  });

  it('refuses a skip target that is not after the trigger', async () => {
    const schema = {
      pages: [
        { id: 'p1', title: 'One', fields: [
          { id: 'f1', type: 'TEXT_INPUT_FIELD', label: 'Earlier' },
          { id: 'f2', type: 'SELECT_FIELD', label: 'Choice', options: ['Yes', 'No'] },
        ]},
      ],
    };
    const result = await makeFullTools(schema).upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Choice', operator: 'equals', value: 'Yes' }],
      actions: [{ type: 'skipToField', field: 'Earlier' }],
      rationale: 'x',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual({ error: expect.stringContaining('must come after') });
  });

  it('checks a skip target against a reorder made earlier in the same turn', async () => {
    const schema = {
      pages: [
        { id: 'p1', title: 'One', fields: [
          { id: 'fa', type: 'TEXT_INPUT_FIELD', label: 'Alpha' },
          { id: 'fb', type: 'TEXT_INPUT_FIELD', label: 'Bravo' },
          { id: 'fc', type: 'SELECT_FIELD', label: 'Choice', options: ['Yes', 'No'] },
        ]},
      ],
    };
    const tools = makeFullTools(schema);
    await tools.reorder.execute!({ scope: 'fields', pageId: 'p1', ids: ['fc', 'fb', 'fa'] }, { messages: [], toolCallId: 'r' });
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Choice', operator: 'equals', value: 'Yes' }],
      actions: [{ type: 'skipToField', field: 'Alpha' }],
      rationale: 'x',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({ rule: { actions: [{ type: 'skipToField', fieldId: 'fa' }] } });
  });

  it('a field with an empty label never partially matches a reference', async () => {
    const schema = {
      pages: [
        { id: 'p1', title: 'One', fields: [
          { id: 'f1', type: 'SELECT_FIELD', label: 'Choice', options: ['Yes', 'No'] },
          { id: 'f2', type: 'TEXT_INPUT_FIELD', label: '★★★' },
          { id: 'f3', type: 'TEXT_INPUT_FIELD', label: 'Delivery address' },
        ]},
      ],
    };
    const result = await makeFullTools(schema).upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Choice', operator: 'equals', value: 'Yes' }],
      actions: [{ type: 'skipToField', field: 'address' }],
      rationale: 'x',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({ rule: { actions: [{ type: 'skipToField', fieldId: 'f3' }] } });
  });

  it('resolves a non-Latin (Tamil) skip target by its label', async () => {
    const schema = {
      pages: [
        { id: 'p1', title: 'One', fields: [
          { id: 'f1', type: 'SELECT_FIELD', label: 'Choice', options: ['Yes', 'No'] },
          { id: 'f2', type: 'TEXT_INPUT_FIELD', label: 'பெயர்' },
          { id: 'f3', type: 'TEXT_INPUT_FIELD', label: 'முகவரி' },
        ]},
      ],
    };
    const result = await makeFullTools(schema).upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Choice', operator: 'equals', value: 'Yes' }],
      actions: [{ type: 'skipToField', field: 'முகவரி' }],
      rationale: 'Skip ahead.',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({ rule: { actions: [{ type: 'skipToField', fieldId: 'f3' }] } });
  });

  it('handles setPageVisibility with defaultState hidden/visible', async () => {
    const multiPageSchema = {
      pages: [
        { id: 'p1', title: 'Main', fields: [
          { id: 'f1', type: 'RADIO_FIELD', label: 'Show extra?', options: ['Yes', 'No'] },
        ]},
        { id: 'p2', title: 'Extra', fields: [] },
      ],
    };
    const tools = makeFullTools(multiPageSchema);
    const showResult = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Show extra?', operator: 'equals', value: 'Yes' }],
      actions: [{ type: 'setPageVisibility', page: 'Extra', defaultState: 'hidden' }],
      rationale: 'Show extra page.',
    }, { messages: [], toolCallId: 'test' });
    expect(showResult).toMatchObject({ type: 'PROPOSE_CONDITION_RULE', rule: { actions: [{ type: 'showPage', pageId: 'p2' }] } });

    const hideResult = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Show extra?', operator: 'equals', value: 'No' }],
      actions: [{ type: 'setPageVisibility', page: 'p2', defaultState: 'visible' }],
      rationale: 'Hide extra page.',
    }, { messages: [], toolCallId: 'test' });
    expect(hideResult).toMatchObject({ type: 'PROPOSE_CONDITION_RULE', rule: { actions: [{ type: 'hidePage', pageId: 'p2' }] } });
  });

  it('rejects unknown page target', async () => {
    const multiPageSchema = {
      pages: [
        { id: 'p1', title: 'Main', fields: [
          { id: 'f1', type: 'SELECT_FIELD', label: 'Choice', options: ['A'] },
        ]},
      ],
    };
    const tools = makeFullTools(multiPageSchema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Choice', operator: 'equals', value: 'A' }],
      actions: [{ type: 'skipToPage', page: 'Nonexistent Page' }],
      rationale: 'Test',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining("couldn't find") }));
  });

  it('rejects ambiguous page title matching multiple pages', async () => {
    const dupPageSchema = {
      pages: [
        { id: 'p1', title: 'Details', fields: [
          { id: 'f1', type: 'SELECT_FIELD', label: 'Choice', options: ['A'] },
        ]},
        { id: 'p2', title: 'Details', fields: [] },
      ],
    };
    const tools = makeFullTools(dupPageSchema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Choice', operator: 'equals', value: 'A' }],
      actions: [{ type: 'skipToPage', page: 'Details' }],
      rationale: 'Test',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining('matches multiple pages') }));
  });

  it('rejects ambiguous field label matching multiple fields', async () => {
    const ambiguousSchema = {
      pages: [{ id: 'p1', title: 'Page', fields: [
        { id: 'f1', type: 'TEXT_INPUT_FIELD', label: 'Name' },
        { id: 'f2', type: 'TEXT_INPUT_FIELD', label: 'Name' },
      ]}],
    };
    const tools = makeFullTools(ambiguousSchema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Name', operator: 'isFilled' }],
      actions: [{ type: 'setFieldVisibility', fields: ['f1'], defaultState: 'hidden' }],
      rationale: 'Test',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining("couldn't find") }));
  });

  it('handles requireField and unrequireField actions', async () => {
    const tools = makeFullTools(schema);
    const reqResult = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Country', operator: 'equals', value: 'India' }],
      actions: [{ type: 'requireField', fields: ['GST field'] }],
      rationale: 'Require GST for India.',
    }, { messages: [], toolCallId: 'test' });
    expect(reqResult).toMatchObject({ type: 'PROPOSE_CONDITION_RULE', rule: { actions: [{ type: 'requireField', fieldIds: ['gst'] }] } });

    const unreqResult = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Country', operator: 'equals', value: 'USA' }],
      actions: [{ type: 'unrequireField', fields: ['GST field'] }],
      rationale: 'Unrequire GST for USA.',
    }, { messages: [], toolCallId: 'test' });
    expect(unreqResult).toMatchObject({ type: 'PROPOSE_CONDITION_RULE', rule: { actions: [{ type: 'unrequireField', fieldIds: ['gst'] }] } });
  });

  it('rejects a term value that is not one of the select field options', async () => {
    const tools = makeFullTools(schema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Country', operator: 'equals', value: 'Germany' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }],
      rationale: 'Test',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining('is not one of the options') }));
  });

  it('normalizes a case/whitespace-mismatched option value to the canonical option text', async () => {
    const tools = makeFullTools(schema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Country', operator: 'equals', value: 'india' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }],
      rationale: 'Test',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({
      type: 'PROPOSE_CONDITION_RULE',
      rule: { terms: [{ fieldId: 'country', operator: 'equals', value: 'India' }] },
    });
  });

  it('rejects an array term value (no operator ever evaluates a list)', async () => {
    const tools = makeFullTools(schema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Country', operator: 'equals', value: ['India', 'USA'] }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }],
      rationale: 'Test',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining('not a list') }));
  });

  const numberDateSchema = {
    pages: [{
      id: 'page-1', title: 'Details', fields: [
        { id: 'age', type: 'NUMBER_FIELD', label: 'Age' },
        { id: 'dob', type: 'DATE_FIELD', label: 'Date of birth' },
        { id: 'gst', type: 'TEXT_INPUT_FIELD', label: 'GST field' },
      ],
    }],
  };

  it('rejects a non-numeric value for a number field', async () => {
    const tools = makeFullTools(numberDateSchema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Age', operator: 'greaterThan', value: 'eighteen' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }],
      rationale: 'Test',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining('not a valid number') }));
  });

  it('coerces a numeric string value for a number field to a number', async () => {
    const tools = makeFullTools(numberDateSchema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Age', operator: 'greaterThan', value: '18' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }],
      rationale: 'Test',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({
      type: 'PROPOSE_CONDITION_RULE',
      rule: { terms: [{ fieldId: 'age', operator: 'greaterThan', value: 18 }] },
    });
  });

  it('rejects a date value that is not YYYY-MM-DD', async () => {
    const tools = makeFullTools(numberDateSchema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Date of birth', operator: 'before', value: 'August 20 2026' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }],
      rationale: 'Test',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining('YYYY-MM-DD') }));
  });

  it('truncates a full ISO datetime value down to the YYYY-MM-DD date portion', async () => {
    const tools = makeFullTools(numberDateSchema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Date of birth', operator: 'before', value: '2026-08-20T00:00:00.000Z' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }],
      rationale: 'Test',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({
      type: 'PROPOSE_CONDITION_RULE',
      rule: { terms: [{ fieldId: 'dob', operator: 'before', value: '2026-08-20' }] },
    });
  });

  describe('time and yes/no triggers', () => {
    const timeYesNoSchema = {
      pages: [{
        id: 'page-1', title: 'Details', fields: [
          { id: 'start', type: FieldType.TIME_FIELD, label: 'Start time' },
          { id: 'consent', type: FieldType.YES_NO_FIELD, label: 'Consent', yesLabel: 'ஆம்', noLabel: 'இல்லை' },
          { id: 'gst', type: 'TEXT_INPUT_FIELD', label: 'GST field' },
        ],
      }],
    };
    const propose = (term: Record<string, unknown>) =>
      makeFullTools(timeYesNoSchema).upsertConditionRule.execute!({
        combinator: 'all',
        terms: [term],
        actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'hidden' }],
        rationale: 'Test',
      }, { messages: [], toolCallId: 'test' });

    it.each(['equals', 'notEquals', 'before', 'after'])('rejects a time "%s" term with no value', async (operator) => {
      const result = await propose({ field: 'Start time', operator });
      expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining('14:30') }));
    });

    it('still accepts a time isFilled term without a value', async () => {
      const result = await propose({ field: 'Start time', operator: 'isFilled' });
      expect(result).toMatchObject({ type: 'PROPOSE_CONDITION_RULE', rule: { terms: [{ fieldId: 'start', operator: 'isFilled' }] } });
    });

    it.each([
      ['ஆம்', 'yes'],
      ['இல்லை', 'no'],
      ['yes', 'yes'],
      ['No', 'no'],
    ])('maps the Tamil-labelled answer "%s" to the stored "%s"', async (value, stored) => {
      const result = await propose({ field: 'Consent', operator: 'equals', value });
      expect(result).toMatchObject({ type: 'PROPOSE_CONDITION_RULE', rule: { terms: [{ fieldId: 'consent', value: stored }] } });
    });

    it('rejects a yes/no value that is neither answer', async () => {
      const result = await propose({ field: 'Consent', operator: 'equals', value: 'சரி' });
      expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining('must be yes or no') }));
    });
  });

  describe('with a grid layout field on the page', () => {
    const gridSchema = {
      pages: [{
        id: 'page-1', title: 'Details', fields: [
          { id: 'g1', type: FieldType.GRID_FIELD, columnWidths: [50, 50] },
          { id: 'country', type: 'SELECT_FIELD', label: 'Country', options: ['India', 'USA'], gridId: 'g1', gridColumn: 0 },
          { id: 'gst', type: 'TEXT_INPUT_FIELD', label: 'GST field', gridId: 'g1', gridColumn: 1 },
        ],
      }],
    };

    it('does not resolve an unrelated label to the unlabelled grid', async () => {
      const tools = makeFullTools(gridSchema);
      const result = await tools.upsertConditionRule.execute!({
        combinator: 'all',
        terms: [{ field: 'Country', operator: 'equals', value: 'India' }],
        actions: [{ type: 'setFieldVisibility', fields: ['Postcode'], defaultState: 'hidden' }],
        rationale: 'Test',
      }, { messages: [], toolCallId: 'test' });
      expect(result).toEqual({ error: 'I couldn\'t find a unique target field matching "Postcode". Please use the exact field label.' });
    });

    it('still resolves a partial label to the real field inside the grid', async () => {
      const tools = makeFullTools(gridSchema);
      const result = await tools.upsertConditionRule.execute!({
        combinator: 'all',
        terms: [{ field: 'Country', operator: 'equals', value: 'India' }],
        actions: [{ type: 'setFieldVisibility', fields: ['GST'], defaultState: 'hidden' }],
        rationale: 'Test',
      }, { messages: [], toolCallId: 'test' });
      expect(result).toMatchObject({
        type: 'PROPOSE_CONDITION_RULE',
        rule: { actions: [{ type: 'showField', fieldIds: ['gst'] }] },
      });
    });
  });
});

describe('updateFields', () => {
  it('returns UPDATE_FIELDS op for a single field (1-elem array)', async () => {
    const tools = makeFullTools();
    const result = await tools.updateFields.execute!({ fieldIds: ['f-1'], updates: { label: 'Full Name', required: true } }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual({ type: 'UPDATE_FIELDS', fieldIds: ['f-1'], updates: { label: 'Full Name', required: true } });
  });

  it('returns UPDATE_FIELDS op for multiple fields', async () => {
    const tools = makeFullTools();
    const result = await tools.updateFields.execute!({ fieldIds: ['f-1', 'f-2', 'f-3'], updates: { required: true } }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual({ type: 'UPDATE_FIELDS', fieldIds: ['f-1', 'f-2', 'f-3'], updates: { required: true } });
  });

  it('returns UPDATE_FIELDS op with validation object', async () => {
    const tools = makeFullTools();
    const result = await tools.updateFields.execute!({ fieldIds: ['f-1'], updates: { validation: { minLength: 2, maxLength: 50 } } }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual({ type: 'UPDATE_FIELDS', fieldIds: ['f-1'], updates: { validation: { minLength: 2, maxLength: 50 } } });
  });

  it('returns UPDATE_FIELDS op with min/max for number field', async () => {
    const tools = makeFullTools();
    const result = await tools.updateFields.execute!({ fieldIds: ['f-1'], updates: { min: 0, max: 100 } }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual({ type: 'UPDATE_FIELDS', fieldIds: ['f-1'], updates: { min: 0, max: 100 } });
  });

  it('accepts placeholder: null (and hint: null) and turns them into a clear', async () => {
    const tools = makeFullTools();
    const parsed = tools.updateFields.inputSchema.safeParse({ fieldIds: ['f-1'], updates: { placeholder: null, hint: null } });
    expect(parsed.success).toBe(true);
    const result = await tools.updateFields.execute!(parsed.data, { messages: [], toolCallId: 'test' });
    expect(result).toEqual({ type: 'UPDATE_FIELDS', fieldIds: ['f-1'], updates: { placeholder: '', hint: '' } });
  });

  it('treats a null or blank label and a null required as "leave unchanged"', async () => {
    const tools = makeFullTools();
    const parsed = tools.updateFields.inputSchema.safeParse({
      fieldIds: ['f-1'], updates: { label: null, required: null, options: null, placeholder: 'Jane' },
    });
    expect(parsed.success).toBe(true);
    const result = await tools.updateFields.execute!(parsed.data, { messages: [], toolCallId: 'test' });
    expect(result).toEqual({ type: 'UPDATE_FIELDS', fieldIds: ['f-1'], updates: { placeholder: 'Jane' } });
    const blank = await tools.updateFields.execute!({ fieldIds: ['f-1'], updates: { label: '   ' } }, { messages: [], toolCallId: 'test' });
    expect((blank as any).updates).toEqual({});
  });

  it('keeps null on keys where it already means "clear" (min/max, rating labels)', async () => {
    const tools = makeFullTools();
    const result = await tools.updateFields.execute!({ fieldIds: ['f-1'], updates: { min: null, lowLabel: null } }, { messages: [], toolCallId: 'test' });
    expect((result as any).updates).toEqual({ min: null, lowLabel: null });
  });

  it('unwraps updates sent as a one-element array', () => {
    const tools = makeFullTools();
    const parsed = tools.updateFields.inputSchema.safeParse({ fieldIds: ['f-1'], updates: [{ label: 'Your name' }] });
    expect(parsed.success).toBe(true);
    expect(parsed.data.updates).toEqual({ label: 'Your name' });
    expect(tools.updateFields.inputSchema.safeParse({ fieldIds: ['f-1'], updates: [{ label: 'a' }, { label: 'b' }] }).success).toBe(false);
  });
});

describe('updateFieldsBatch', () => {
  const ctx = { messages: [], toolCallId: 'test' };

  it('returns one UPDATE_FIELDS_BATCH op with different updates per field', async () => {
    const tools = makeFullTools();
    const parsed = tools.updateFieldsBatch.inputSchema.safeParse({
      items: [
        { fieldId: 'f-1', updates: { label: 'பெயர்', placeholder: null } },
        { fieldId: 'f-2', updates: [{ label: 'நாடு', options: ['அமெரிக்கா', 'இங்கிலாந்து'] }] },
      ],
    });
    expect(parsed.success).toBe(true);
    const result = await tools.updateFieldsBatch.execute!(parsed.data, ctx);
    expect(result).toEqual({
      type: 'UPDATE_FIELDS_BATCH',
      items: [
        { fieldId: 'f-1', updates: { label: 'பெயர்', placeholder: '' } },
        { fieldId: 'f-2', updates: { label: 'நாடு', options: ['அமெரிக்கா', 'இங்கிலாந்து'] } },
      ],
    });
  });

  it('rejects unknown field ids and lists them', async () => {
    const tools = makeFullTools();
    const result: any = await tools.updateFieldsBatch.execute!({
      items: [{ fieldId: 'f-1', updates: { label: 'A' } }, { fieldId: 'nope', updates: { label: 'B' } }],
    }, ctx);
    expect(result.type).toBeUndefined();
    expect(result.error).toContain('nope');
    expect(result.error).not.toContain('f-1,');
  });

  it('caps the batch size', () => {
    const tools = makeFullTools();
    const items = Array.from({ length: 61 }, () => ({ fieldId: 'f-1', updates: { label: 'x' } }));
    expect(tools.updateFieldsBatch.inputSchema.safeParse({ items }).success).toBe(false);
    expect(tools.updateFieldsBatch.inputSchema.safeParse({ items: items.slice(0, 60) }).success).toBe(true);
  });

  it('validates slider ranges and applies nothing when one item is invalid', async () => {
    const schema = {
      pages: [{ id: 'page-1', fields: [
        { id: 's-1', type: 'slider_field', label: 'S', minValue: 10, maxValue: 50 },
        { id: 's-2', type: 'slider_field', label: 'T', minValue: 0, maxValue: 100 },
      ] }],
    };
    const tools = makeFullTools(schema);
    const bad: any = await tools.updateFieldsBatch.execute!({
      items: [{ fieldId: 's-2', updates: { sliderMax: 20 } }, { fieldId: 's-1', updates: { sliderMin: 60 } }],
    }, ctx);
    expect(bad.error).toMatch(/s-1/);
    // s-2's range was not committed: a later min of 30 is still valid against max 100
    const ok: any = await tools.updateFields.execute!({ fieldIds: ['s-2'], updates: { sliderMin: 30 } }, ctx);
    expect(ok.type).toBe('UPDATE_FIELDS');
  });

  it('is offered in the core and full tiers but not minimal', () => {
    expect(Object.keys(createFormEditTools(mockSchema, { toolTier: 'core' }))).toContain('updateFieldsBatch');
    expect(Object.keys(createFormEditTools(mockSchema, { toolTier: 'full' }))).toContain('updateFieldsBatch');
    expect(Object.keys(createFormEditTools(mockSchema, { toolTier: 'minimal' }))).not.toContain('updateFieldsBatch');
  });
});

describe('removeFields (propose, no immediate delete)', () => {
  it('returns PROPOSE_DELETE_FIELDS with label resolved from schema and 0 count when no formId', async () => {
    const tools = makeFullTools();
    const result = await tools.removeFields.execute!({ fieldIds: ['f-2'] }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.type).toBe('PROPOSE_DELETE_FIELDS');
    expect(result.fields).toEqual([{ fieldId: 'f-2', label: 'Country', responseCount: 0 }]);
  });

  it('returns one entry per fieldId, falling back to the id when the field is unknown', async () => {
    const tools = makeFullTools();
    const result = await tools.removeFields.execute!({ fieldIds: ['f-1', 'missing'] }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.type).toBe('PROPOSE_DELETE_FIELDS');
    expect(result.fields).toEqual([
      { fieldId: 'f-1', label: 'Name', responseCount: 0 },
      { fieldId: 'missing', label: 'missing', responseCount: 0 },
    ]);
  });
});

describe('relocateField', () => {
  it('returns RELOCATE_FIELD op with mode="move" and null insertAfterFieldId', async () => {
    const tools = makeFullTools();
    const result = await tools.relocateField.execute!(
      { fieldId: 'f-1', targetPageId: 'page-2', insertAfterFieldId: null, mode: 'move' },
      { messages: [], toolCallId: 'test' }
    ) as any;
    expect(result).toEqual({ type: 'RELOCATE_FIELD', fieldId: 'f-1', targetPageId: 'page-2', insertAfterFieldId: null, mode: 'move' });
  });

  it('returns RELOCATE_FIELD op with mode="copy" and insertAfterFieldId', async () => {
    const tools = makeFullTools();
    const result = await tools.relocateField.execute!(
      { fieldId: 'f-2', targetPageId: 'page-2', insertAfterFieldId: 'f-3', mode: 'copy' },
      { messages: [], toolCallId: 'test' }
    ) as any;
    expect(result).toEqual({ type: 'RELOCATE_FIELD', fieldId: 'f-2', targetPageId: 'page-2', insertAfterFieldId: 'f-3', mode: 'copy' });
  });
});

describe('reorder', () => {
  it('returns REORDER op for scope="fields" with pageId', async () => {
    const tools = makeFullTools();
    const result = await tools.reorder.execute!({ scope: 'fields', ids: ['f-2', 'f-1'], pageId: 'page-1' }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual({ type: 'REORDER', scope: 'fields', ids: ['f-2', 'f-1'], pageId: 'page-1' });
  });

  it('returns REORDER op for scope="pages"', async () => {
    const tools = makeFullTools();
    const result = await tools.reorder.execute!({ scope: 'pages', ids: ['page-2', 'page-1'] }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual({ type: 'REORDER', scope: 'pages', ids: ['page-2', 'page-1'] });
  });

  it('returns error when scope="fields" but pageId is missing', async () => {
    const tools = makeFullTools();
    const result = await tools.reorder.execute!({ scope: 'fields', ids: ['f-2', 'f-1'] }, { messages: [], toolCallId: 'test' }) as any;
    expect(result).toHaveProperty('error');
    expect(result.error).toMatch(/pageId/i);
  });
});

describe('updateLayout', () => {
  it('returns UPDATE_LAYOUT op', async () => {
    const tools = makeFullTools();
    const result = await tools.updateLayout.execute!({ content: '<h1>Hello</h1>', customCTAButtonName: 'Submit' }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual({ type: 'UPDATE_LAYOUT', content: '<h1>Hello</h1>', customCTAButtonName: 'Submit' });
  });

  it('passes design tokens through', async () => {
    const tools = makeFullTools();
    const result = await tools.updateLayout.execute!({ tokens: { primaryColor: '#ea580c', radius: 'lg' } }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual({ type: 'UPDATE_LAYOUT', tokens: { primaryColor: '#ea580c', radius: 'lg' } });
  });
});

describe('updateLayout form style', () => {
  const run = (args: any) => makeFullTools().updateLayout.execute!(args, { messages: [], toolCallId: 'test' });

  it('passes pageMode and card options through', async () => {
    expect(await run({ pageMode: 'cards', cards: { autoAdvance: false, progressStyle: 'none' } })).toEqual({
      type: 'UPDATE_LAYOUT',
      pageMode: 'cards',
      cards: { autoAdvance: false, progressStyle: 'none' },
    });
    expect(await run({ cards: { showQuestionList: true } })).toEqual({ type: 'UPDATE_LAYOUT', cards: { showQuestionList: true } });
    expect(await run({ pageMode: 'multipage' })).toEqual({ type: 'UPDATE_LAYOUT', pageMode: 'multipage' });
  });

  it('does not offer a presentation option (card forms are always full screen)', () => {
    const schema = (makeFullTools().updateLayout as any).inputSchema;
    expect(schema.parse({ cards: { presentation: 'fullscreen' } })).toEqual({ cards: {} });
  });

  it('refuses a form-style change when the builder has card forms off', async () => {
    const tools = makeFullTools(mockSchema, { cardFormsEnabled: false });
    const result = await tools.updateLayout.execute!({ pageMode: 'cards' }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual({ error: expect.stringContaining('not available') });
    const other = await tools.updateLayout.execute!({ content: '<h1>Hi</h1>' }, { messages: [], toolCallId: 'test' });
    expect(other).toMatchObject({ type: 'UPDATE_LAYOUT', content: '<h1>Hi</h1>' });
  });

  it('drops card options that sanitize to nothing', async () => {
    expect(await run({ cards: {} })).toEqual({ type: 'UPDATE_LAYOUT' });
  });

  it('rejects an unknown pageMode or progress style at the schema', () => {
    const schema = (makeFullTools().updateLayout as any).inputSchema;
    expect(schema.safeParse({ pageMode: 'single_page' }).success).toBe(false);
    expect(schema.safeParse({ cards: { progressStyle: 'ring' } }).success).toBe(false);
    expect(schema.safeParse({ cards: { showQuestionList: 'yes' } }).success).toBe(false);
    expect(schema.safeParse({ pageMode: 'cards', cards: { showQuestionNumbers: false } }).success).toBe(true);
  });
});

describe('renamePage', () => {
  it('returns RENAME_PAGE op', async () => {
    const tools = makeFullTools();
    const result = await tools.renamePage.execute!({ pageId: 'page-1', newTitle: 'Contact Details' }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual({ type: 'RENAME_PAGE', pageId: 'page-1', newTitle: 'Contact Details' });
  });
});

describe('addPage', () => {
  it('returns ADD_PAGE op with a generated non-empty pageId', async () => {
    const tools = makeFullTools();
    const result = await tools.addPage.execute!({ title: 'Step 2', insertAfterPageId: null }, { messages: [], toolCallId: 'test' }) as any;
    expect(result).toMatchObject({ type: 'ADD_PAGE', title: 'Step 2', insertAfterPageId: null });
    expect(typeof result.pageId).toBe('string');
    expect(result.pageId.length).toBeGreaterThan(0);
    expect(result.pageId).toMatch(/^p[a-zA-Z0-9]{9}$/);
  });
});

describe('removePage (propose, no immediate delete)', () => {
  it('returns PROPOSE_DELETE_PAGE with title, field count, and 0 responses when no formId', async () => {
    const tools = makeFullTools();
    const result = await tools.removePage.execute!({ pageId: 'page-2' }, { messages: [], toolCallId: 'test' }) as any;
    expect(result).toMatchObject({
      type: 'PROPOSE_DELETE_PAGE',
      pageId: 'page-2',
      fieldCount: 1,
      responseCount: 0,
    });
    // page-2 has no title in mockSchema → fallback
    expect(typeof result.pageTitle).toBe('string');
  });

  it('returns error when only one page exists (last-page guard)', async () => {
    const tools = makeFullTools({ pages: [mockSchema.pages[0]] });
    const result = await tools.removePage.execute!({ pageId: 'page-1' }, { messages: [], toolCallId: 'test' }) as any;
    expect(result).toHaveProperty('error');
    expect(result.error).toMatch(/last page/i);
  });

  it('returns error when the page does not exist', async () => {
    const tools = makeFullTools();
    const result = await tools.removePage.execute!({ pageId: 'nope' }, { messages: [], toolCallId: 'test' }) as any;
    expect(result).toHaveProperty('error');
    expect(result.error).toMatch(/not found/i);
  });

  it('includes a warning when the page still has fields, to prevent data loss during merge', async () => {
    const tools = makeFullTools();
    // page-2 has 1 field in mockSchema
    const result = await tools.removePage.execute!({ pageId: 'page-2' }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.type).toBe('PROPOSE_DELETE_PAGE');
    expect(result.fieldCount).toBeGreaterThan(0);
    expect(typeof result.warning).toBe('string');
    expect(result.warning).toMatch(/relocateField/i);
  });

  it('does not include a warning when the page is already empty', async () => {
    const emptyPageSchema = {
      pages: [
        { id: 'p1', title: 'Page 1', fields: [{ id: 'f1', type: 'text_input_field', label: 'Name' }] },
        { id: 'p2', title: 'Empty Page', fields: [] },
      ],
    };
    const tools = makeFullTools(emptyPageSchema);
    const result = await tools.removePage.execute!({ pageId: 'p2' }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.type).toBe('PROPOSE_DELETE_PAGE');
    expect(result.fieldCount).toBe(0);
    expect(result.warning).toBeUndefined();
  });
});

describe('proposeFieldTypeChange (propose, no immediate change)', () => {
  it('returns PROPOSE_FIELD_TYPE_CHANGE with normalized current type and label', async () => {
    const tools = makeFullTools();
    const result = await tools.proposeFieldTypeChange.execute!(
      { fieldId: 'f-1', newFieldType: 'select' },
      { messages: [], toolCallId: 'test' }
    ) as any;
    expect(result).toMatchObject({
      type: 'PROPOSE_FIELD_TYPE_CHANGE',
      fieldId: 'f-1',
      label: 'Name',
      currentType: 'text',       // normalized from TEXT_INPUT_FIELD
      newFieldType: 'select',
      responseCount: 0,
    });
  });

  it('errors when the field does not exist', async () => {
    const tools = makeFullTools();
    const result = await tools.proposeFieldTypeChange.execute!(
      { fieldId: 'missing', newFieldType: 'email' },
      { messages: [], toolCallId: 'test' }
    ) as any;
    expect(result).toHaveProperty('error');
    expect(result.error).toMatch(/not found/i);
  });

  it('errors when converting to the same type', async () => {
    const tools = makeFullTools();
    // f-2 is SELECT_FIELD → normalized 'select'
    const result = await tools.proposeFieldTypeChange.execute!(
      { fieldId: 'f-2', newFieldType: 'select' },
      { messages: [], toolCallId: 'test' }
    ) as any;
    expect(result).toHaveProperty('error');
    expect(result.error).toMatch(/already/i);
  });
});

describe('navigateToPage', () => {
  it('returns NAVIGATE_TO_PAGE with pageId', async () => {
    const tools = makeFullTools(); // use mockSchema (has fields) so proposeValidation is included
    const result = await tools.navigateToPage.execute!({ pageId: 'p1' }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.type).toBe('NAVIGATE_TO_PAGE');
    expect(result.pageId).toBe('p1');
  });
});

describe('proposeValidation', () => {
  it('returns PROPOSE_VALIDATION op with suggestions', async () => {
    const tools = makeFullTools(); // use mockSchema (has fields) so proposeValidation is included
    const result = await tools.proposeValidation.execute!({
      suggestions: [
        { fieldId: 'f1', fieldLabel: 'Age', fieldType: 'number', min: 0, max: 120 },
      ],
      rationale: 'Age should be between 0 and 120',
    }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.type).toBe('PROPOSE_VALIDATION');
    expect(result.suggestions[0].fieldId).toBe('f1');
  });
});

describe('tool description lengths', () => {
  // Use mockSchema (with pages+fields) so all tools including conditional ones are included.
  const tools = makeFullTools();

  // Limits updated to reflect Phase 1.4 enhanced descriptions that embed behavioral rules.
  // These descriptions are intentionally longer since they carry rules that were previously
  // in the static system prompt — moving rules to tool descriptions reduces system prompt tokens.
  const LIMITS: Record<string, number> = {
    listFields:             130,
    getField:               120,
    addField:               250,   // enhanced: embeds "use addField, never updateFields" rule
    updateFields:           420,   // enhanced: embeds batching + explicit edit rules + null clears
    updateFieldsBatch:      260,
    removeFields:           250,
    relocateField:          250,   // enhanced: embeds merge-pages workflow
    reorder:                125,
    updateLayout:            70,
    renamePage:              55,
    addPage:                200,   // enhanced: embeds pageId usage rule
    removePage:             200,   // enhanced: embeds confirmation card rule
    navigateToPage:         135,
    proposeValidation:      200,   // enhanced: embeds confirmation card rule
    proposeFieldTypeChange: 280,   // enhanced: embeds confirmation card rule
  };

  for (const [name, limit] of Object.entries(LIMITS)) {
    it(`${name} description is under ${limit} chars`, () => {
      const desc = (tools as any)[name]?.description as string | undefined;
      // If tool is undefined it means it's conditionally excluded (shouldn't happen with mockSchema + full tier)
      expect(desc, `Tool '${name}' not found in full tool set — check conditional inclusion logic`).toBeDefined();
      expect(desc!.length).toBeLessThanOrEqual(limit);
    });
  }
});

// ── Plugin (integration) tools ────────────────────────────────────────────────

const PLUGIN_TOOL_NAMES = ['listPlugins', 'proposePlugin', 'updatePlugin', 'removePlugin'];

// Schema with an email field and choice fields for email/quiz config resolution.
const pluginSchema = {
  pages: [{
    id: 'p1', title: 'Quiz', fields: [
      { id: 'contact', type: 'EMAIL_FIELD', label: 'Contact email' },
      { id: 'q1', type: 'SELECT_FIELD', label: 'Capital of France', options: ['Paris', 'Lyon'] },
      { id: 'q2', type: 'RADIO_FIELD', label: 'Two plus two', options: ['3', '4'] },
      { id: 'notes', type: 'TEXT_AREA_FIELD', label: 'Notes' },
    ],
  }],
};

const makePluginTools = (opts: Record<string, unknown> = {}) =>
  createFormEditTools(pluginSchema, { toolTier: 'full', canManagePlugins: true, ...opts }) as any;

describe('plugin tool gating (OWNER + full tier only)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('gives non-owners only a proposePlugin that refuses (no plugin is ever proposed)', async () => {
    const tools = createFormEditTools(mockSchema, { toolTier: 'full' }) as any;
    const keys = Object.keys(tools);
    for (const name of PLUGIN_TOOL_NAMES.filter((n) => n !== 'proposePlugin')) expect(keys).not.toContain(name);
    const result = await tools.proposePlugin.execute(
      { pluginType: 'email', name: 'Notify', email: { recipientEmail: 'a@example.com', subject: 's', message: 'm' }, rationale: 'r' },
      { toolCallId: 't', messages: [] }
    );
    expect(result).toEqual({ error: expect.stringMatching(/only the form owner/i) });
    expect(result).not.toHaveProperty('type');
  });

  it('includes plugin tools when canManagePlugins is true and tier is full', () => {
    const keys = Object.keys(createFormEditTools(mockSchema, { toolTier: 'full', canManagePlugins: true }));
    for (const name of PLUGIN_TOOL_NAMES) expect(keys).toContain(name);
  });

  it('never includes plugin tools on core or minimal tiers, even for owners', () => {
    for (const toolTier of ['core', 'minimal'] as const) {
      const keys = Object.keys(createFormEditTools(mockSchema, { toolTier, canManagePlugins: true }));
      for (const name of PLUGIN_TOOL_NAMES) expect(keys).not.toContain(name);
    }
  });
});

describe('listPlugins', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns empty list without querying when formId is missing', async () => {
    const tools = makePluginTools();
    const result = await tools.listPlugins.execute!({}, { messages: [], toolCallId: 'test' }) as any;
    expect(result).toEqual({ summary: '0 integrations', plugins: [] });
    expect(vi.mocked(prisma.formPlugin.findMany)).not.toHaveBeenCalled();
  });

  it('returns compact id|type|"name"|on/off lines', async () => {
    vi.mocked(prisma.formPlugin.findMany).mockResolvedValueOnce([
      { id: 'pl-1', type: 'webhook', name: 'CRM sync', enabled: true },
      { id: 'pl-2', type: 'email', name: 'Notify team', enabled: false },
    ] as any);
    const tools = makePluginTools({ formId: 'form-1' });
    const result = await tools.listPlugins.execute!({}, { messages: [], toolCallId: 'test' }) as any;
    expect(result.summary).toBe('2 integrations');
    expect(result.plugins).toEqual(['pl-1|webhook|"CRM sync"|on', 'pl-2|email|"Notify team"|off']);
  });
});

describe('proposePlugin (proposal only)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('proposes a webhook with an https URL and never carries a secret', async () => {
    const tools = makePluginTools();
    const result = await tools.proposePlugin.execute!({
      pluginType: 'webhook', name: 'CRM sync',
      webhook: { url: 'https://example.com/hook', secret: 's3cret' } as any,
      rationale: 'Send submissions to the CRM.',
    }, { messages: [], toolCallId: 'test' }) as any;
    expect(result).toEqual({
      type: 'PROPOSE_CREATE_PLUGIN',
      pluginType: 'webhook',
      name: 'CRM sync',
      config: { type: 'webhook', url: 'https://example.com/hook' },
      events: ['form.submitted'],
      rationale: 'Send submissions to the CRM.',
    });
  });

  it('rejects a webhook URL that targets a private address', async () => {
    const tools = makePluginTools();
    const result = await tools.proposePlugin.execute!({
      pluginType: 'webhook', name: 'Internal', webhook: { url: 'https://169.254.169.254/latest' }, rationale: 'x',
    }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.error).toMatch(/not allowed/i);
  });

  it('rejects a non-https webhook URL', async () => {
    const tools = makePluginTools();
    const result = await tools.proposePlugin.execute!({
      pluginType: 'webhook', name: 'Bad', webhook: { url: 'http://example.com/hook' }, rationale: 'x',
    }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.error).toMatch(/https/i);
  });

  it('rejects an unparseable webhook URL', async () => {
    const tools = makePluginTools();
    const result = await tools.proposePlugin.execute!({
      pluginType: 'webhook', name: 'Bad', webhook: { url: 'not a url' }, rationale: 'x',
    }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.error).toMatch(/not a valid URL/i);
  });

  it('rejects a webhook proposal missing its config block', async () => {
    const tools = makePluginTools();
    const result = await tools.proposePlugin.execute!({
      pluginType: 'webhook', name: 'Bad', rationale: 'x',
    }, { messages: [], toolCallId: 'test' }) as any;
    expect(result).toHaveProperty('error');
  });

  it('proposes an email plugin resolving recipientField by label to an email field', async () => {
    const tools = makePluginTools();
    const result = await tools.proposePlugin.execute!({
      pluginType: 'email', name: 'Notify',
      email: { recipientField: 'Contact email', subject: 'New response', message: 'You got a response.' },
      rationale: 'Notify the submitter contact.',
    }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.type).toBe('PROPOSE_CREATE_PLUGIN');
    expect(result.config).toMatchObject({
      type: 'email',
      recipientFieldId: 'contact',
      recipientFieldLabel: 'Contact email',
      subject: 'New response',
    });
  });

  it('rejects an email plugin with neither recipientEmail nor recipientField', async () => {
    const tools = makePluginTools();
    const result = await tools.proposePlugin.execute!({
      pluginType: 'email', name: 'Notify',
      email: { subject: 'Hi', message: 'Body' }, rationale: 'x',
    }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.error).toMatch(/recipient/i);
  });

  it('rejects an invalid static recipient address', async () => {
    const tools = makePluginTools();
    const result = await tools.proposePlugin.execute!({
      pluginType: 'email', name: 'Notify',
      email: { recipientEmail: 'not-an-email', subject: 'Hi', message: 'Body' }, rationale: 'x',
    }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.error).toMatch(/not a valid email/i);
  });

  it('rejects a recipientField that is not an email field', async () => {
    const tools = makePluginTools();
    const result = await tools.proposePlugin.execute!({
      pluginType: 'email', name: 'Notify',
      email: { recipientField: 'Notes', subject: 'Hi', message: 'Body' }, rationale: 'x',
    }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.error).toMatch(/not an email field/i);
  });

  it('no longer accepts "quiz-grading" as a pluginType (deprecated — native quiz mode replaces it)', () => {
    const tools = makePluginTools();
    const parsed = tools.proposePlugin.inputSchema.safeParse({
      pluginType: 'quiz-grading', name: 'Auto grade', rationale: 'x',
    });
    expect(parsed.success).toBe(false);
  });
});

describe('updatePlugin / removePlugin (proposals only)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('updatePlugin errors when nothing would change', async () => {
    const tools = makePluginTools({ formId: 'form-1' });
    const result = await tools.updatePlugin.execute!({ pluginId: 'pl-1', rationale: 'x' }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.error).toMatch(/nothing to change/i);
  });

  it('updatePlugin errors for an unknown plugin id', async () => {
    vi.mocked(prisma.formPlugin.findFirst).mockResolvedValueOnce(null);
    const tools = makePluginTools({ formId: 'form-1' });
    const result = await tools.updatePlugin.execute!({ pluginId: 'nope', enabled: false, rationale: 'x' }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.error).toMatch(/not found/i);
  });

  it('updatePlugin proposes an enable/disable change for an existing plugin', async () => {
    vi.mocked(prisma.formPlugin.findFirst).mockResolvedValueOnce({ id: 'pl-1', type: 'webhook', name: 'CRM sync', enabled: true } as any);
    const tools = makePluginTools({ formId: 'form-1' });
    const result = await tools.updatePlugin.execute!({ pluginId: 'pl-1', enabled: false, rationale: 'Turn it off.' }, { messages: [], toolCallId: 'test' }) as any;
    expect(result).toEqual({
      type: 'PROPOSE_UPDATE_PLUGIN',
      pluginId: 'pl-1',
      pluginType: 'webhook',
      name: 'CRM sync',
      updates: { enabled: false },
      rationale: 'Turn it off.',
    });
  });

  it('removePlugin errors for an unknown plugin id', async () => {
    vi.mocked(prisma.formPlugin.findFirst).mockResolvedValueOnce(null);
    const tools = makePluginTools({ formId: 'form-1' });
    const result = await tools.removePlugin.execute!({ pluginId: 'nope', rationale: 'x' }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.error).toMatch(/not found/i);
  });

  it('removePlugin proposes deletion of an existing plugin', async () => {
    vi.mocked(prisma.formPlugin.findFirst).mockResolvedValueOnce({ id: 'pl-2', type: 'email', name: 'Notify team' } as any);
    const tools = makePluginTools({ formId: 'form-1' });
    const result = await tools.removePlugin.execute!({ pluginId: 'pl-2', rationale: 'No longer needed.' }, { messages: [], toolCallId: 'test' }) as any;
    expect(result).toEqual({
      type: 'PROPOSE_DELETE_PLUGIN',
      pluginId: 'pl-2',
      pluginType: 'email',
      name: 'Notify team',
      rationale: 'No longer needed.',
    });
  });
});

describe('plugin tool description lengths', () => {
  const tools = makePluginTools();
  const LIMITS: Record<string, number> = {
    listPlugins: 130,
    proposePlugin: 260, // embeds proposal + config-block + field-reference rules
    updatePlugin: 135,
    removePlugin: 120,
  };
  for (const [name, limit] of Object.entries(LIMITS)) {
    it(`${name} description is under ${limit} chars`, () => {
      const desc = (tools as any)[name]?.description as string | undefined;
      expect(desc).toBeDefined();
      expect(desc!.length).toBeLessThanOrEqual(limit);
    });
  }
});

describe('hidden field paramName', () => {
  const base = { pageId: 'p1', insertAfterFieldId: null, fieldType: 'hidden', label: 'Source', required: false, placeholder: null, options: null };

  it('rejects names the embed frame reserves, on add and on update', () => {
    const tools = makeFullTools();
    expect(tools.addField.inputSchema.safeParse({ ...base, paramName: 'mode' }).success).toBe(false);
    expect(tools.updateFields.inputSchema.safeParse({ fieldIds: ['f-1'], updates: { paramName: 'Origin' } }).success).toBe(false);
  });

  it('accepts ordinary names and clearing the name', () => {
    const tools = makeFullTools();
    expect(tools.addField.inputSchema.safeParse({ ...base, paramName: 'utm_source' }).success).toBe(true);
    expect(tools.updateFields.inputSchema.safeParse({ fieldIds: ['f-1'], updates: { paramName: '' } }).success).toBe(true);
    expect(tools.updateFields.inputSchema.safeParse({ fieldIds: ['f-1'], updates: { paramName: null } }).success).toBe(true);
  });
});

describe('slider range and single-pick answer keys', () => {
  const ctx = { messages: [], toolCallId: 'test' };
  const sliderSchema = {
    pages: [{ id: 'page-1', fields: [{ id: 's-1', type: 'slider_field', label: 'S', minValue: 10, maxValue: 50 }] }],
  };

  it('addField rejects a slider whose max is not above its min', async () => {
    const result: any = await makeFullTools().addField.execute!({
      pageId: 'page-1', insertAfterFieldId: null, fieldType: 'slider', label: 'S',
      required: false, placeholder: null, options: null, sliderMin: 50, sliderMax: 10,
    }, ctx);
    expect(result.error).toMatch(/greater than its lowest value/);
    expect(result.type).toBeUndefined();
  });

  it('addField checks a lone bound against the default of the other', async () => {
    const result: any = await makeFullTools().addField.execute!({
      pageId: 'page-1', insertAfterFieldId: null, fieldType: 'slider', label: 'S',
      required: false, placeholder: null, options: null, sliderMin: 150,
    }, ctx);
    expect(result.error).toBeDefined();
  });

  it('addField rejects slider bounds beyond the limit', async () => {
    const result: any = await makeFullTools().addField.execute!({
      pageId: 'page-1', insertAfterFieldId: null, fieldType: 'slider', label: 'S',
      required: false, placeholder: null, options: null, sliderMin: 0, sliderMax: 5_000_000_000,
    }, ctx);
    expect(result.error).toMatch(/between/);
    expect(result.type).toBeUndefined();
  });

  it('updateFields rejects slider bounds beyond the limit', async () => {
    const tools = makeFullTools(JSON.parse(JSON.stringify(sliderSchema)));
    const bad: any = await tools.updateFields.execute!({ fieldIds: ['s-1'], updates: { sliderMin: -2_000_000_000 } }, ctx);
    expect(bad.error).toMatch(/between/);
  });

  it('addField accepts a valid slider range', async () => {
    const result: any = await makeFullTools().addField.execute!({
      pageId: 'page-1', insertAfterFieldId: null, fieldType: 'slider', label: 'S',
      required: false, placeholder: null, options: null, sliderMin: 1, sliderMax: 10,
    }, ctx);
    expect(result.type).toBe('ADD_FIELD');
  });

  it('updateFields checks a new bound against the existing one', async () => {
    const tools = makeFullTools(sliderSchema);
    const bad: any = await tools.updateFields.execute!({ fieldIds: ['s-1'], updates: { sliderMax: 5 } }, ctx);
    expect(bad.error).toBeDefined();
    const ok: any = await tools.updateFields.execute!({ fieldIds: ['s-1'], updates: { sliderMax: 80 } }, ctx);
    expect(ok.type).toBe('UPDATE_FIELDS');
  });

  it('updateFields validates later slider edits against bounds accepted earlier in the turn', async () => {
    const schema = JSON.parse(JSON.stringify(sliderSchema));
    const tools = makeFullTools(schema);
    const first: any = await tools.updateFields.execute!({ fieldIds: ['s-1'], updates: { sliderMax: 90 } }, ctx);
    expect(first.type).toBe('UPDATE_FIELDS');
    const second: any = await tools.updateFields.execute!({ fieldIds: ['s-1'], updates: { sliderMin: 60 } }, ctx);
    expect(second.type).toBe('UPDATE_FIELDS');
    const invalid: any = await tools.updateFields.execute!({ fieldIds: ['s-1'], updates: { sliderMin: 95 } }, ctx);
    expect(invalid.error).toBeDefined();
  });

  it('updateFields treats a null slider bound as unchanged, in the check and in the applied update', async () => {
    const tools = makeFullTools(JSON.parse(JSON.stringify(sliderSchema)));
    const bad: any = await tools.updateFields.execute!(
      { fieldIds: ['s-1'], updates: { sliderMin: 60, sliderMax: null } },
      ctx
    );
    expect(bad.error).toBeDefined();
    const ok: any = await tools.updateFields.execute!(
      { fieldIds: ['s-1'], updates: { sliderMin: 20, sliderMax: null } },
      ctx
    );
    expect(ok.type).toBe('UPDATE_FIELDS');
    expect(ok.updates.sliderMin).toBe(20);
    expect('sliderMax' in ok.updates).toBe(false);
  });

  it('addField keeps a single correct option for a single-pick image choice', async () => {
    const args = {
      pageId: 'page-1', insertAfterFieldId: null, fieldType: 'imageChoice', label: 'Pick',
      required: false, placeholder: null, options: ['A', 'B', 'C'], correctAnswers: ['A', 'B'],
    };
    const single: any = await makeFullTools().addField.execute!(args, ctx);
    expect(single.correctAnswers).toHaveLength(1);
    const multi: any = await makeFullTools().addField.execute!({ ...args, multiple: true }, ctx);
    expect(multi.correctAnswers).toHaveLength(2);
  });
});

describe('signature and matrix in the AI editor', () => {
  const schema = {
    pages: [{
      id: 'page-1', title: 'Details', fields: [
        {
          id: 'm1', type: 'matrix_field', label: 'Satisfaction',
          rows: [{ id: 'r1', label: 'Service' }, { id: 'r2', label: 'Price' }],
          columns: [{ id: 'c1', label: 'Poor' }, { id: 'c2', label: 'Great' }],
        },
        { id: 'sig', type: 'signature_field', label: 'Sign here' },
        { id: 'note', type: 'TEXT_INPUT_FIELD', label: 'Note' },
      ],
    }],
  };
  const run = (term: Record<string, unknown>) =>
    makeFullTools(schema).upsertConditionRule.execute!({
      combinator: 'all',
      terms: [term],
      actions: [{ type: 'setFieldVisibility', fields: ['Note'], defaultState: 'hidden' }],
      rationale: 'Test',
    }, { messages: [], toolCallId: 'test' });

  it('lists both types with their tokens', async () => {
    const result = await makeFullTools(schema).listFields.execute!({}, { messages: [], toolCallId: 't' });
    const text = JSON.stringify(result);
    expect(text).toContain('matrix');
    expect(text).toContain('signature');
  });

  it('turns "<row>: <column>" into the stored rowId:columnId pair', async () => {
    const result = await run({ field: 'Satisfaction', operator: 'equals', value: 'service: great' });
    expect(result).toMatchObject({
      type: 'PROPOSE_CONDITION_RULE',
      rule: { terms: [{ fieldId: 'm1', operator: 'equals', value: 'r1:c2' }] },
    });
  });

  it('rejects an unknown row or column and lists the choices', async () => {
    const result = await run({ field: 'Satisfaction', operator: 'equals', value: 'Speed: Great' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining('Rows: Service, Price') }));
  });

  it('allows only isEmpty/isFilled for a signature', async () => {
    expect(await run({ field: 'Sign here', operator: 'isFilled' })).toMatchObject({ type: 'PROPOSE_CONDITION_RULE' });
    expect(await run({ field: 'Sign here', operator: 'equals', value: 'x' })).toEqual(
      expect.objectContaining({ error: expect.any(String) })
    );
  });

  it('proposes converting a field to signature or matrix', async () => {
    for (const newFieldType of ['signature', 'matrix'] as const) {
      const result = await makeFullTools(schema).proposeFieldTypeChange.execute!(
        { fieldId: 'note', newFieldType }, { messages: [], toolCallId: 't' });
      expect(result).toMatchObject({ type: 'PROPOSE_FIELD_TYPE_CHANGE', newFieldType });
    }
  });

  it('addField carries matrix rows and columns', async () => {
    const result = await makeFullTools(schema).addField.execute!({
      pageId: 'page-1', fieldType: 'matrix', label: 'Rate', rows: ['A', 'B'], columns: ['Bad', 'Good'],
    }, { messages: [], toolCallId: 't' });
    expect(result).toMatchObject({ type: 'ADD_FIELD', fieldType: 'matrix' });
    expect(JSON.stringify(result)).toContain('Bad');
  });
});

describe('resolveMatrixConditionLabels', () => {
  const config = {
    rows: [
      { id: 'r1', label: 'Q1: Service' },
      { id: 'r2', label: 'Q1' },
      { id: 'r3', label: 'விலை' },
      { id: 'r4', label: 'சேவை' },
    ],
    columns: [
      { id: 'c1', label: 'Good' },
      { id: 'c2', label: 'நல்லது' },
      { id: 'c3', label: 'மோசம்' },
    ],
  };

  it('handles row labels that contain a colon (longest prefix first)', () => {
    const { row, column } = resolveMatrixConditionLabels(config, 'Q1: Service: Good');
    expect([row?.id, column?.id]).toEqual(['r1', 'c1']);
    const short = resolveMatrixConditionLabels(config, 'Q1: Good');
    expect([short.row?.id, short.column?.id]).toEqual(['r2', 'c1']);
  });

  it('keeps distinct non-Latin labels apart instead of picking the first', () => {
    const { row, column } = resolveMatrixConditionLabels(config, 'சேவை: மோசம்');
    expect([row?.id, column?.id]).toEqual(['r4', 'c3']);
  });

  it('returns nulls for an unknown label', () => {
    expect(resolveMatrixConditionLabels(config, 'Nope: Good')).toEqual({ row: null, column: null });
  });
});

describe('address and ranking fields', () => {
  const schema = {
    pages: [{
      id: 'page-1', title: 'Details', fields: [
        { id: 'addr', type: 'address_field', label: 'Home address' },
        { id: 'rank', type: 'RANKING_FIELD', label: 'Priorities', options: ['Speed', 'Price'] },
      ],
    }],
  };

  it('lists them with their tokens, stored in either case', async () => {
    const tools = makeFullTools(schema);
    const result = await tools.listFields!.execute!({ pageId: undefined }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.pages[0]).toContain('addr|address|"Home address"');
    expect(result.pages[0]).toContain('rank|ranking|"Priorities"');
  });

  it('adds an address with its parts and a ranking with its options', async () => {
    const tools = makeFullTools(schema);
    const address: any = await tools.addField.execute!({
      pageId: 'page-1', insertAfterFieldId: null, fieldType: 'address',
      label: 'Delivery address', required: true, placeholder: null, options: null,
      shownParts: ['line1', 'city'], requiredParts: ['city'], defaultCountry: 'India',
    }, { messages: [], toolCallId: 'test' });
    expect(address).toMatchObject({ type: 'ADD_FIELD', fieldType: 'address', shownParts: ['line1', 'city'], requiredParts: ['city'], defaultCountry: 'India' });

    const ranking: any = await tools.addField.execute!({
      pageId: 'page-1', insertAfterFieldId: null, fieldType: 'ranking',
      label: 'Rank these', required: false, placeholder: null, options: ['A', 'B', 'C'],
    }, { messages: [], toolCallId: 'test' });
    expect(ranking).toMatchObject({ type: 'ADD_FIELD', fieldType: 'ranking', options: ['A', 'B', 'C'] });
  });

  it('offers text rules for an address and choice rules for a ranking', async () => {
    const tools = makeFullTools(schema);
    const ok: any = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Home address', operator: 'contains', value: 'Chennai' }],
      actions: [{ type: 'setFieldVisibility', fields: ['Priorities'], defaultState: 'visible' }],
      rationale: 'Test',
    }, { messages: [], toolCallId: 'test' });
    expect(ok).toMatchObject({ type: 'PROPOSE_CONDITION_RULE', rule: { terms: [{ fieldId: 'addr', operator: 'contains', value: 'Chennai' }] } });

    const bad: any = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Home address', operator: 'greaterThan', value: '5' }],
      actions: [{ type: 'setFieldVisibility', fields: ['Priorities'], defaultState: 'visible' }],
      rationale: 'Test',
    }, { messages: [], toolCallId: 'test' });
    expect(bad).toEqual(expect.objectContaining({ error: expect.any(String) }));
  });

  it('canonicalizes the option a ranking rule compares against', async () => {
    const tools = makeFullTools(schema);
    const result: any = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Priorities', operator: 'equals', value: ' speed ' }],
      actions: [{ type: 'setFieldVisibility', fields: ['Home address'], defaultState: 'visible' }],
      rationale: 'Test',
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({ type: 'PROPOSE_CONDITION_RULE', rule: { terms: [{ fieldId: 'rank', operator: 'equals', value: 'Speed' }] } });

    const wrong: any = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Priorities', operator: 'equals', value: 'Support' }],
      actions: [{ type: 'setFieldVisibility', fields: ['Home address'], defaultState: 'visible' }],
      rationale: 'Test',
    }, { messages: [], toolCallId: 'test' });
    expect(wrong).toEqual(expect.objectContaining({ error: expect.stringContaining('is not one of the options') }));
  });
});
