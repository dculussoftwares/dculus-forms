// apps/backend/src/lib/__tests__/aiFormEditTools.test.ts
import { describe, it, expect, vi } from 'vitest';
import { FieldType } from '@dculus/types';
import { compactToolResult, createFormEditTools } from '../aiFormEditTools.js';
import { resolveMatrixConditionLabels } from '../aiConditionTools.js';
import { CORE_TOOLS, LINK_TOOLS, READ_TOOLS, TOOL_GROUPS } from '../aiToolGroups.js';

vi.mock('../prisma.js', () => ({ prisma: {} }));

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

// Cast as any: tests call tools directly, with schemas that don't carry every field property.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const makeFullTools = (schema: any = mockSchema, opts: Record<string, unknown> = {}) =>
  createFormEditTools(schema, opts) as any;
const ctx = { messages: [], toolCallId: 'test' };

/** Adds one field to page-1 and returns its ADD_FIELD operation, or the error. */
const addOne = async (field: Record<string, unknown>, tools = makeFullTools(), page: Record<string, unknown> = {}) => {
  const result = await tools.addFields.execute({ pages: [{ pageId: 'page-1', insertAfterFieldId: null, ...page, fields: [field] }] }, ctx);
  return result.error ? result : result.ops.find((op: any) => op.type === 'ADD_FIELD');
};
/** Applies one change to some fields. */
const update = (tools: any, fieldIds: string[], change: Record<string, unknown>) =>
  tools.updateFields.execute({ items: [{ fieldIds, ...change }] }, ctx);

describe('createFormEditTools', () => {
  it('has a tool for every name in the core set and the groups, and nothing outside them', () => {
    const names = Object.keys(makeFullTools(mockSchema, { canManageAutomations: true }));
    const offered = [...CORE_TOOLS, ...READ_TOOLS, ...LINK_TOOLS, ...Object.values(TOOL_GROUPS).flat()];
    expect([...names].sort()).toEqual([...offered].sort());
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

describe('addFields', () => {
  it('adds pages and fields in one batch and returns the ids it made', async () => {
    const tools = makeFullTools();
    const result = await tools.addFields.execute({
      pages: [
        { pageId: 'page-1', insertAfterFieldId: 'f-1', fields: [{ type: 'text', label: ' Last name ' }, { type: 'phone', label: 'Phone', required: true }] },
        { pageId: null, title: 'Feedback', insertAfterPageId: 'page-1', insertAfterFieldId: null, fields: [{ type: 'textarea', label: 'Comments', max: 500 }] },
      ],
    }, ctx);
    expect(result.type).toBe('BATCH');
    expect(result.ops.map((op: any) => op.type)).toEqual(['ADD_FIELD', 'ADD_FIELD', 'ADD_PAGE', 'ADD_FIELD']);
    const [last, phone, page, comments] = result.ops;
    expect(last).toEqual({ type: 'ADD_FIELD', fieldId: expect.stringMatching(/^f[a-zA-Z0-9]{9}$/), pageId: 'page-1', insertAfterFieldId: 'f-1', fieldType: 'text', label: 'Last name', required: false, placeholder: null, options: null });
    // Fields keep the order given: each one goes after the one before it
    expect(phone).toMatchObject({ insertAfterFieldId: last.fieldId, required: true });
    expect(page).toEqual({ type: 'ADD_PAGE', pageId: expect.stringMatching(/^p[a-zA-Z0-9]{9}$/), title: 'Feedback', insertAfterPageId: 'page-1' });
    expect(comments).toMatchObject({ pageId: page.pageId, validation: { maxLength: 500 } });
    expect(result.created).toEqual([
      { pageId: 'page-1', fields: [`${last.fieldId}|Last name`, `${phone.fieldId}|Phone`] },
      { pageId: page.pageId, fields: [`${comments.fieldId}|Comments`] },
    ]);
  });

  it('lets later calls in the same turn use what it added', async () => {
    const tools = makeFullTools();
    const added = await addOne({ type: 'radio', label: 'Contact method', options: ['Email', 'Phone'] }, tools);
    const rule = await tools.upsertConditionRule.execute({
      combinator: 'all',
      terms: [{ field: 'Contact method', operator: 'equals', value: 'Phone' }],
      actions: [{ type: 'requireField', fields: ['Name'] }],
    }, ctx);
    expect(rule.rule.terms[0].fieldId).toBe(added.fieldId);
  });

  it('puts fields at the top of a page with "start"', async () => {
    const result = await makeFullTools().addFields.execute({
      pages: [{ pageId: 'page-1', insertAfterFieldId: 'start', fields: [{ type: 'richtext', label: '<h2>Hello</h2>' }, { type: 'text', label: 'First' }] }],
    }, ctx);
    const ids = result.ops.filter((op: any) => op.fieldId).map((op: any) => op.fieldId);
    expect(result.ops.at(-1)).toEqual({ type: 'REORDER', scope: 'fields', pageId: 'page-1', ids: [...ids, 'f-1', 'f-2'] });
  });

  it('retitles the page it fills', async () => {
    const result = await makeFullTools().addFields.execute({
      pages: [{ pageId: 'page-1', title: 'Your details', insertAfterFieldId: null, fields: [{ type: 'text', label: 'City' }] }],
    }, ctx);
    expect(result.ops[0]).toEqual({ type: 'RENAME_PAGE', pageId: 'page-1', newTitle: 'Your details' });
  });

  it('adds nothing at all when one part is wrong', async () => {
    const tools = makeFullTools();
    const good = { type: 'text', label: 'Kept out' };
    for (const pages of [
      [{ pageId: 'page-1', insertAfterFieldId: null, fields: [good] }, { pageId: 'nope', insertAfterFieldId: null, fields: [good] }],
      [{ pageId: 'page-1', insertAfterFieldId: null, fields: [good, { type: 'select', label: 'Pick', options: ['One'] }] }],
      [{ pageId: 'page-1', insertAfterFieldId: 'f-3', fields: [good] }],
      [{ pageId: null, insertAfterFieldId: null, fields: [good] }],
      [{ pageId: 'page-1', insertAfterFieldId: null, fields: [good, { type: 'richtext', label: '<script>x</script>' }] }],
    ]) {
      const result = await tools.addFields.execute({ pages }, ctx);
      expect(result).toEqual({ error: expect.stringContaining('Nothing was changed') });
    }
    expect(JSON.stringify(await tools.listFields.execute({}, ctx))).not.toContain('Kept out');
  });

  it('refuses an answer key on a type that has none, or one that is not an option', async () => {
    expect((await addOne({ type: 'text', label: 'Capital?', correctAnswers: ['Paris'] })).error).toMatch(/cannot have correctAnswers/);
    expect((await addOne({ type: 'radio', label: 'Capital?', options: ['Paris', 'Rome'], correctAnswers: ['Berlin'] })).error).toMatch(/Not an option: Berlin/);
  });

  it('keeps option order without a key, and reshuffles a quiz question', async () => {
    const plain = await addOne({ type: 'radio', label: 'Colour', options: ['Red', 'Green', 'Red ', 'Blue'] });
    expect(plain.options).toEqual(['Red', 'Green', 'Blue']);
    expect(plain.correctAnswers).toBeUndefined();

    const quiz = { type: 'radio', label: 'Capital of France?', options: ['Paris', 'Berlin', 'Rome', 'Madrid'], correctAnswers: ['Paris'] };
    const results = await Promise.all(Array.from({ length: 40 }, () => addOne(quiz)));
    expect(results.every((op) => op.correctAnswers[0] === 'Paris' && [...op.options].sort().join() === 'Berlin,Madrid,Paris,Rome')).toBe(true);
    expect(results.some((op) => op.options.join() !== quiz.options.join())).toBe(true);
  });

  it('reads min and max as the limit that fits the type', async () => {
    expect(await addOne({ type: 'number', label: 'Age', min: 18, max: '99' })).toMatchObject({ min: 18, max: 99 });
    expect(await addOne({ type: 'text', label: 'Code', min: 2, max: 8 })).toMatchObject({ validation: { minLength: 2, maxLength: 8 } });
    expect(await addOne({ type: 'checkbox', label: 'Topics', options: ['A', 'B', 'C'], max: 2 })).toMatchObject({ validation: { maxSelections: 2 } });
    expect(await addOne({ type: 'date', label: 'Visit', min: '2026-01-01' })).toMatchObject({ minDate: '2026-01-01' });
    expect(await addOne({ type: 'time', label: 'At', min: '9:00', max: '17:30' })).toMatchObject({ maxTime: '17:30' });
    expect(await addOne({ type: 'rating', label: 'Recommend us?', ratingStyle: 'scale', min: 0, max: 10 })).toMatchObject({ ratingStyle: 'scale', ratingMin: 0, ratingMax: 10 });
    expect(await addOne({ type: 'rating', label: 'Stars' })).toMatchObject({ ratingStyle: 'stars', ratingMin: 1, ratingMax: 5 });
  });

  it('refuses limits that make no sense', async () => {
    for (const field of [
      { type: 'number', label: 'N', min: 10, max: 1 },
      { type: 'number', label: 'N', min: 'ten' },
      { type: 'text', label: 'T', max: -1 },
      { type: 'date', label: 'D', min: '2026-02-30' },
      { type: 'date', label: 'D', min: '2026-05-01', max: '2026-01-01' },
      { type: 'time', label: 'T', min: 'noon' },
      { type: 'rating', label: 'R', max: 20 },
      { type: 'email', label: 'E', max: 5 },
    ]) expect(await addOne(field), JSON.stringify(field)).toHaveProperty('error');
  });
});

describe('upsertConditionRule', () => {
  const schema = {
    pages: [{
      id: 'page-1', title: 'Details', fields: [
        { id: 'country', type: 'SELECT_FIELD', label: 'Country', options: ['India', 'USA'] },
        { id: 'gst', type: 'TEXT_INPUT_FIELD', label: 'GST field' },
        { id: 'heading', type: 'RICH_TEXT_FIELD', label: 'Information' },
      ],
    }],
  };

  it('resolves labels to ids and returns the rule to add', async () => {
    const tools = makeFullTools(schema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'country', operator: 'equals', value: 'India' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'hidden' }],
    }, { messages: [], toolCallId: 'test' });

    expect(result).toMatchObject({
      type: 'ADD_CONDITION_RULE',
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
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({
      type: 'ADD_CONDITION_RULE',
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
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({
      type: 'ADD_CONDITION_RULE',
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
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }],
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining('not valid') }));
  });

  it('rejects hidden/display-only fields as triggers with a helpful message', async () => {
    const tools = makeFullTools(schema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all', terms: [{ field: 'Information', operator: 'isFilled' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }],
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining('display-only') }));
  });

  it('rejects unknown fields with a helpful message', async () => {
    const tools = makeFullTools(schema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all', terms: [{ field: 'Missing field', operator: 'isFilled' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }],
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining("couldn't find") }));
  });

  it('resolves trigger field by direct id (not label)', async () => {
    const tools = makeFullTools(schema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'any',
      terms: [{ field: 'country', operator: 'equals', value: 'USA' }],
      actions: [{ type: 'setFieldVisibility', fields: ['gst'], defaultState: 'visible' }],
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({ type: 'ADD_CONDITION_RULE', rule: { combinator: 'any' } });
  });

  it('rejects unknown action target field', async () => {
    const tools = makeFullTools(schema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Country', operator: 'equals', value: 'India' }],
      actions: [{ type: 'setFieldVisibility', fields: ['Nonexistent field'], defaultState: 'hidden' }],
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
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({
      type: 'ADD_CONDITION_RULE',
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
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({
      type: 'ADD_CONDITION_RULE',
      rule: { actions: [{ type: 'skipToField', fieldId: 'f3' }] },
    });
    const missing = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Choice', operator: 'equals', value: 'Yes' }],
      actions: [{ type: 'skipToField', field: 'Nope' }],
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
    }, { messages: [], toolCallId: 'test' });
    expect(showResult).toMatchObject({ type: 'ADD_CONDITION_RULE', rule: { actions: [{ type: 'showPage', pageId: 'p2' }] } });

    const hideResult = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Show extra?', operator: 'equals', value: 'No' }],
      actions: [{ type: 'setPageVisibility', page: 'p2', defaultState: 'visible' }],
    }, { messages: [], toolCallId: 'test' });
    expect(hideResult).toMatchObject({ type: 'ADD_CONDITION_RULE', rule: { actions: [{ type: 'hidePage', pageId: 'p2' }] } });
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
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining("couldn't find") }));
  });

  it('handles requireField and unrequireField actions', async () => {
    const tools = makeFullTools(schema);
    const reqResult = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Country', operator: 'equals', value: 'India' }],
      actions: [{ type: 'requireField', fields: ['GST field'] }],
    }, { messages: [], toolCallId: 'test' });
    expect(reqResult).toMatchObject({ type: 'ADD_CONDITION_RULE', rule: { actions: [{ type: 'requireField', fieldIds: ['gst'] }] } });

    const unreqResult = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Country', operator: 'equals', value: 'USA' }],
      actions: [{ type: 'unrequireField', fields: ['GST field'] }],
    }, { messages: [], toolCallId: 'test' });
    expect(unreqResult).toMatchObject({ type: 'ADD_CONDITION_RULE', rule: { actions: [{ type: 'unrequireField', fieldIds: ['gst'] }] } });
  });

  it('rejects a term value that is not one of the select field options', async () => {
    const tools = makeFullTools(schema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Country', operator: 'equals', value: 'Germany' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }],
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining('is not one of the options') }));
  });

  it('normalizes a case/whitespace-mismatched option value to the canonical option text', async () => {
    const tools = makeFullTools(schema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Country', operator: 'equals', value: 'india' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }],
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({
      type: 'ADD_CONDITION_RULE',
      rule: { terms: [{ fieldId: 'country', operator: 'equals', value: 'India' }] },
    });
  });

  it('rejects an array term value (no operator ever evaluates a list)', async () => {
    const tools = makeFullTools(schema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Country', operator: 'equals', value: ['India', 'USA'] }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }],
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
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining('not a valid number') }));
  });

  it('coerces a numeric string value for a number field to a number', async () => {
    const tools = makeFullTools(numberDateSchema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Age', operator: 'greaterThan', value: '18' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }],
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({
      type: 'ADD_CONDITION_RULE',
      rule: { terms: [{ fieldId: 'age', operator: 'greaterThan', value: 18 }] },
    });
  });

  it('rejects a date value that is not YYYY-MM-DD', async () => {
    const tools = makeFullTools(numberDateSchema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Date of birth', operator: 'before', value: 'August 20 2026' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }],
    }, { messages: [], toolCallId: 'test' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining('YYYY-MM-DD') }));
  });

  it('truncates a full ISO datetime value down to the YYYY-MM-DD date portion', async () => {
    const tools = makeFullTools(numberDateSchema);
    const result = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Date of birth', operator: 'before', value: '2026-08-20T00:00:00.000Z' }],
      actions: [{ type: 'setFieldVisibility', fields: ['GST field'], defaultState: 'visible' }],
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({
      type: 'ADD_CONDITION_RULE',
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
      }, { messages: [], toolCallId: 'test' });

    it.each(['equals', 'notEquals', 'before', 'after'])('rejects a time "%s" term with no value', async (operator) => {
      const result = await propose({ field: 'Start time', operator });
      expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining('14:30') }));
    });

    it('still accepts a time isFilled term without a value', async () => {
      const result = await propose({ field: 'Start time', operator: 'isFilled' });
      expect(result).toMatchObject({ type: 'ADD_CONDITION_RULE', rule: { terms: [{ fieldId: 'start', operator: 'isFilled' }] } });
    });

    it.each([
      ['ஆம்', 'yes'],
      ['இல்லை', 'no'],
      ['yes', 'yes'],
      ['No', 'no'],
    ])('maps the Tamil-labelled answer "%s" to the stored "%s"', async (value, stored) => {
      const result = await propose({ field: 'Consent', operator: 'equals', value });
      expect(result).toMatchObject({ type: 'ADD_CONDITION_RULE', rule: { terms: [{ fieldId: 'consent', value: stored }] } });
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
      }, { messages: [], toolCallId: 'test' });
      expect(result).toEqual({ error: 'I couldn\'t find a unique target field matching "Postcode". Please use the exact field label.' });
    });

    it('still resolves a partial label to the real field inside the grid', async () => {
      const tools = makeFullTools(gridSchema);
      const result = await tools.upsertConditionRule.execute!({
        combinator: 'all',
        terms: [{ field: 'Country', operator: 'equals', value: 'India' }],
        actions: [{ type: 'setFieldVisibility', fields: ['GST'], defaultState: 'hidden' }],
      }, { messages: [], toolCallId: 'test' });
      expect(result).toMatchObject({
        type: 'ADD_CONDITION_RULE',
        rule: { actions: [{ type: 'showField', fieldIds: ['gst'] }] },
      });
    });
  });
});

describe('updateFields', () => {
  it('returns one operation with a change per field', async () => {
    const result = await makeFullTools().updateFields.execute({
      items: [{ fieldIds: ['f-1', 'f-3'], required: false }, { fieldIds: ['f-2'], label: 'நாடு', options: ['அமெரிக்கா', 'இங்கிலாந்து'] }],
    }, ctx);
    expect(result).toEqual({
      type: 'UPDATE_FIELDS_BATCH',
      items: [
        { fieldId: 'f-1', updates: { required: false } },
        { fieldId: 'f-3', updates: { required: false } },
        { fieldId: 'f-2', updates: { label: 'நாடு', options: ['அமெரிக்கா', 'இங்கிலாந்து'] } },
      ],
    });
  });

  it('clears a placeholder, hint or limit with null and ignores other nulls', async () => {
    const tools = makeFullTools();
    expect((await update(tools, ['f-1'], { placeholder: null, hint: null, label: null, required: null, max: null })).items[0].updates)
      .toEqual({ placeholder: '', hint: '', validation: { maxLength: null } });
  });

  it('says so when nothing would change', async () => {
    expect((await update(makeFullTools(), ['f-1'], { label: '   ', required: null })).error).toMatch(/Nothing to change/);
  });

  it('rejects unknown field ids and lists them', async () => {
    const result = await update(makeFullTools(), ['f-1', 'nope'], { label: 'A' });
    expect(result.error).toMatch(/Unknown field ids: nope\./);
    expect(result.type).toBeUndefined();
  });

  it('refuses options on a question that has none, and text edits on a layout block', async () => {
    expect((await update(makeFullTools(), ['f-1'], { options: ['A', 'B'] })).error).toMatch(/proposeFieldTypeChange/);
    const tools = makeFullTools({ pages: [{ id: 'page-1', fields: [{ id: 'r-1', type: 'rich_text_field', content: '<p>x</p>' }] }] });
    expect((await update(tools, ['r-1'], { label: 'A' })).error).toMatch(/updateRichText/);
  });

  it('drops a quoted answer when the user asked for that', async () => {
    const tools = makeFullTools({ pages: [{ id: 'page-1', fields: [{ id: 'f-9', type: 'text_input_field', label: 'Thanks {{f-1}}, your city?' }] }] });
    expect((await update(tools, ['f-9'], { label: 'Your city?', removeRecall: true })).items).toEqual([{ fieldId: 'f-9', updates: { label: 'Your city?' } }]);
  });

  it('leaves out fields the change has no effect on, and says which', async () => {
    const tools = makeFullTools({ pages: [{ id: 'page-1', fields: [
      { id: 't', type: 'text_input_field', label: 'Name', required: false },
      { id: 'e', type: 'email_field', label: 'Email', required: true },
      { id: 'h', type: 'hidden_field', label: 'utm' },
    ] }] });
    const required = await update(tools, ['t', 'h'], { required: true });
    expect(required.items).toEqual([{ fieldId: 't', updates: { required: true } }]);
    expect(compactToolResult(required)).toEqual({ applied: true, noEffectOn: ['utm'] });
    // null limits on a type without limits
    const cleared = await update(tools, ['t', 'e'], { required: false, min: null, max: null });
    expect(cleared.items.map((item: any) => item.fieldId)).toEqual(['t', 'e']);
    expect((await update(tools, ['e'], { min: 3 })).error).toMatch(/no min or max/);
  });

  it('refuses to drop the answer an existing label quotes', async () => {
    const tools = makeFullTools({ pages: [{ id: 'page-1', fields: [{ id: 'f-9', type: 'text_input_field', label: 'Thanks {{f-1}}, your city?' }] }] });
    expect((await update(tools, ['f-9'], { label: 'Your city?' })).error).toContain('{{f-1}}');
    expect((await update(tools, ['f-9'], { label: '{{f-1}}, which city?' })).type).toBe('UPDATE_FIELDS_BATCH');
  });

  it('caps the batch size', () => {
    const tools = makeFullTools();
    const items = Array.from({ length: 61 }, () => ({ fieldIds: ['f-1'], label: 'x' }));
    expect(tools.updateFields.inputSchema.safeParse({ items }).success).toBe(false);
    expect(tools.updateFields.inputSchema.safeParse({ items: items.slice(0, 60) }).success).toBe(true);
  });

  it('applies nothing when one item is invalid', async () => {
    const tools = makeFullTools({
      pages: [{ id: 'page-1', fields: [
        { id: 's-1', type: 'slider_field', label: 'S', minValue: 10, maxValue: 50 },
        { id: 's-2', type: 'slider_field', label: 'T', minValue: 0, maxValue: 100 },
      ] }],
    });
    const bad = await tools.updateFields.execute({ items: [{ fieldIds: ['s-2'], max: 20 }, { fieldIds: ['s-1'], min: 60 }] }, ctx);
    expect(bad.error).toContain('Nothing was changed');
    // s-2's range was put back: a later min of 30 is still valid against max 100
    expect((await update(tools, ['s-2'], { min: 30 })).type).toBe('UPDATE_FIELDS_BATCH');
  });
});

describe('removeFields (propose, no immediate delete)', () => {
  it('returns PROPOSE_DELETE_FIELDS with label resolved from schema and 0 count when no formId', async () => {
    const tools = makeFullTools();
    const result = await tools.removeFields.execute!({ fieldIds: ['f-2'] }, { messages: [], toolCallId: 'test' }) as any;
    expect(result.type).toBe('PROPOSE_DELETE_FIELDS');
    expect(result.fields).toEqual([{ fieldId: 'f-2', label: 'Country', responseCount: 0 }]);
  });

  it('refuses unknown ids instead of showing them on the card', async () => {
    const result = await makeFullTools().removeFields.execute({ fieldIds: ['f-1', 'missing'] }, ctx);
    expect(result).toEqual({ error: expect.stringContaining('missing') });
  });
});

describe('moveFields', () => {
  const move = (input: Record<string, unknown>, tools = makeFullTools()) => tools.moveFields.execute(input, ctx);

  it('moves fields to another page in the order given', async () => {
    const result = await move({ fieldIds: ['f-2', 'f-1'], targetPageId: 'page-2', insertAfterFieldId: 'f-3' });
    expect(result.ops).toEqual([
      { type: 'RELOCATE_FIELD', fieldId: 'f-2', targetPageId: 'page-2', insertAfterFieldId: 'f-3', mode: 'move' },
      { type: 'RELOCATE_FIELD', fieldId: 'f-1', targetPageId: 'page-2', insertAfterFieldId: 'f-2', mode: 'move' },
    ]);
  });

  it('turns a move within a page into one new order', async () => {
    const result = await move({ fieldIds: ['f-1'], targetPageId: 'page-1' });
    expect(result.ops).toEqual([{ type: 'REORDER', scope: 'fields', ids: ['f-2', 'f-1'], pageId: 'page-1' }]);
  });

  it('copies with a new id', async () => {
    const result = await move({ fieldIds: ['f-2'], targetPageId: 'page-2', copy: true });
    const { newFieldId } = result.ops[0];
    expect(newFieldId).not.toBe('f-2');
    expect(result.ops[0]).toMatchObject({ mode: 'copy', fieldId: 'f-2', insertAfterFieldId: null });
    expect(result.created).toEqual([{ pageId: 'page-2', fields: [`${newFieldId}|Country`] }]);
  });

  it('refuses an unknown page, field or position', async () => {
    expect(await move({ fieldIds: ['f-1'], targetPageId: 'nope' })).toHaveProperty('error');
    expect(await move({ fieldIds: ['nope'], targetPageId: 'page-2' })).toHaveProperty('error');
    expect(await move({ fieldIds: ['f-1'], targetPageId: 'page-2', insertAfterFieldId: 'f-2' })).toHaveProperty('error');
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

describe('removePage (propose, no immediate delete)', () => {
  it('returns PROPOSE_DELETE_PAGE with title, field count, and 0 responses when no formId', async () => {
    const tools = makeFullTools();
    const result = await tools.removePage.execute!({ pageId: 'page-2' }, { messages: [], toolCallId: 'test' }) as any;
    expect(result).toMatchObject({
      type: 'PROPOSE_DELETE_PAGE',
      pageId: 'page-2',
      fieldCount: 1,
      fieldIds: [expect.any(String)],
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
    expect(result.warning).toMatch(/moveFields/i);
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

describe('what the model reads back', () => {
  it('gets ids and outcomes, not the payload it just wrote', () => {
    const created = [{ pageId: 'p', fields: ['f1|Name'] }];
    expect(compactToolResult({ type: 'BATCH', ops: [{ type: 'ADD_FIELD' }], created })).toEqual({ created });
    expect(compactToolResult({ type: 'CREATE_GRID', gridId: 'g1', pageId: 'p' })).toEqual({ gridId: 'g1' });
    expect(compactToolResult({ type: 'ADD_CONDITION_RULE', rule: {}, summary: 'If A then B' })).toEqual({ applied: 'If A then B' });
    expect(compactToolResult({ type: 'UPDATE_LAYOUT', content: '<h1>x</h1>' })).toEqual({ applied: true });
    expect(compactToolResult({ type: 'PROPOSE_DELETE_FIELDS', fields: [] })).toEqual({ notAppliedYet: expect.any(String) });
  });

  it('gets errors and read results whole', () => {
    expect(compactToolResult({ error: 'no' })).toEqual({ error: 'no' });
    expect(compactToolResult({ summary: '2 pages', pages: [] })).toEqual({ summary: '2 pages', pages: [] });
  });
});

describe('hidden field paramName', () => {
  it('rejects names the embed frame reserves, on add and on update', async () => {
    expect((await addOne({ type: 'hidden', label: 'Source', paramName: 'mode' })).error).toMatch(/reserved/);
    const tools = makeFullTools();
    const added = await addOne({ type: 'hidden', label: 'Source', paramName: 'utm_source' }, tools);
    expect(added).toMatchObject({ paramName: 'utm_source', required: false });
    expect((await update(tools, [added.fieldId], { paramName: 'Origin' })).error).toMatch(/reserved/);
    expect((await update(tools, [added.fieldId], { paramName: 'has space' })).error).toMatch(/not a valid/);
    expect((await update(tools, [added.fieldId], { paramName: null })).items[0].updates).toEqual({ paramName: null });
  });
});

describe('slider range and single-pick answer keys', () => {
  const sliderSchema = {
    pages: [{ id: 'page-1', fields: [{ id: 's-1', type: 'slider_field', label: 'S', minValue: 10, maxValue: 50 }] }],
  };
  const slider = (limits: Record<string, unknown>) => addOne({ type: 'slider', label: 'S', ...limits });

  it('checks a new slider, a lone bound against the default of the other', async () => {
    expect((await slider({ min: 50, max: 10 })).error).toMatch(/must be greater/);
    expect((await slider({ min: 150 })).error).toBeDefined();
    expect((await slider({ min: 0, max: 5_000_000_000 })).error).toMatch(/between/);
    expect(await slider({ min: 1, max: 10, step: 1 })).toMatchObject({ sliderMin: 1, sliderMax: 10, sliderStep: 1 });
  });

  it('checks an edited bound against the stored one and against earlier edits of the turn', async () => {
    const tools = makeFullTools(sliderSchema);
    expect((await update(tools, ['s-1'], { max: 5 })).error).toBeDefined();
    expect((await update(tools, ['s-1'], { min: -2_000_000_000 })).error).toMatch(/between/);
    expect((await update(tools, ['s-1'], { max: 90 })).items[0].updates).toEqual({ sliderMax: 90 });
    expect((await update(tools, ['s-1'], { min: 60 })).type).toBe('UPDATE_FIELDS_BATCH');
    expect((await update(tools, ['s-1'], { min: 95 })).error).toBeDefined();
  });

  it('treats a null slider bound as unchanged, in the check and in the update', async () => {
    const tools = makeFullTools(sliderSchema);
    expect((await update(tools, ['s-1'], { min: 60, max: null })).error).toBeDefined();
    expect((await update(tools, ['s-1'], { min: 20, max: null })).items[0].updates).toEqual({ sliderMin: 20 });
  });

  it('keeps one correct option for a single-pick image choice', async () => {
    const field = { type: 'imageChoice', label: 'Pick', options: ['A', 'B', 'C'], correctAnswers: ['A', 'B'] };
    expect((await addOne(field)).correctAnswers).toHaveLength(1);
    expect((await addOne({ ...field, multiple: true })).correctAnswers).toHaveLength(2);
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
      type: 'ADD_CONDITION_RULE',
      rule: { terms: [{ fieldId: 'm1', operator: 'equals', value: 'r1:c2' }] },
    });
  });

  it('rejects an unknown row or column and lists the choices', async () => {
    const result = await run({ field: 'Satisfaction', operator: 'equals', value: 'Speed: Great' });
    expect(result).toEqual(expect.objectContaining({ error: expect.stringContaining('Rows: Service, Price') }));
  });

  it('allows only isEmpty/isFilled for a signature', async () => {
    expect(await run({ field: 'Sign here', operator: 'isFilled' })).toMatchObject({ type: 'ADD_CONDITION_RULE' });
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

  it('gives matrix rows and columns ids, and keeps the ids of labels that stay', async () => {
    const tools = makeFullTools(schema);
    const added = await addOne({ type: 'matrix', label: 'Rate', rows: ['A', 'B'], columns: ['Bad', 'Good'] }, tools);
    expect(added.columns.map((column: any) => column.label)).toEqual(['Bad', 'Good']);
    expect(added.rows[0].id).toBeTruthy();
    const result = await update(tools, ['m1'], { rows: ['Price', 'Service', 'Speed'] });
    expect(result.items[0].updates.rows.map((row: any) => row.id).slice(0, 2)).toEqual(['r2', 'r1']);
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
    expect(await addOne({ type: 'address', label: 'Delivery address', required: true, shownParts: ['line1', 'city'], requiredParts: ['city'], defaultCountry: 'India' }, tools))
      .toMatchObject({ fieldType: 'address', shownParts: ['line1', 'city'], requiredParts: ['city'], defaultCountry: 'India' });
    expect(await addOne({ type: 'ranking', label: 'Rank these', options: ['A', 'B', 'C'] }, tools)).toMatchObject({ fieldType: 'ranking', options: ['A', 'B', 'C'] });
  });

  it('offers text rules for an address and choice rules for a ranking', async () => {
    const tools = makeFullTools(schema);
    const ok: any = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Home address', operator: 'contains', value: 'Chennai' }],
      actions: [{ type: 'setFieldVisibility', fields: ['Priorities'], defaultState: 'visible' }],
    }, { messages: [], toolCallId: 'test' });
    expect(ok).toMatchObject({ type: 'ADD_CONDITION_RULE', rule: { terms: [{ fieldId: 'addr', operator: 'contains', value: 'Chennai' }] } });

    const bad: any = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Home address', operator: 'greaterThan', value: '5' }],
      actions: [{ type: 'setFieldVisibility', fields: ['Priorities'], defaultState: 'visible' }],
    }, { messages: [], toolCallId: 'test' });
    expect(bad).toEqual(expect.objectContaining({ error: expect.any(String) }));
  });

  it('canonicalizes the option a ranking rule compares against', async () => {
    const tools = makeFullTools(schema);
    const result: any = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Priorities', operator: 'equals', value: ' speed ' }],
      actions: [{ type: 'setFieldVisibility', fields: ['Home address'], defaultState: 'visible' }],
    }, { messages: [], toolCallId: 'test' });
    expect(result).toMatchObject({ type: 'ADD_CONDITION_RULE', rule: { terms: [{ fieldId: 'rank', operator: 'equals', value: 'Speed' }] } });

    const wrong: any = await tools.upsertConditionRule.execute!({
      combinator: 'all',
      terms: [{ field: 'Priorities', operator: 'equals', value: 'Support' }],
      actions: [{ type: 'setFieldVisibility', fields: ['Home address'], defaultState: 'visible' }],
    }, { messages: [], toolCallId: 'test' });
    expect(wrong).toEqual(expect.objectContaining({ error: expect.stringContaining('is not one of the options') }));
  });
});
