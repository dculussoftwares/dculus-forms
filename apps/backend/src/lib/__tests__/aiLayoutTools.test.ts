// AI chat layout tools: rich text blocks and grid layouts (lib/aiLayoutTools.ts)
import { describe, it, expect, vi } from 'vitest';
import { createFormEditTools } from '../aiFormEditTools.js';
import { droppedRecallTokens, richTextContentError, richTextSnippet } from '../aiLayoutTools.js';
import { buildEphemeralContext, SNAPSHOT_FIELD_THRESHOLD } from '../../routes/aiChat.js';

vi.mock('../prisma.js', () => ({
  prisma: { formPlugin: { findMany: vi.fn().mockResolvedValue([]), findFirst: vi.fn().mockResolvedValue(null) } },
}));

const schema = () => ({
  pages: [
    {
      id: 'p1',
      title: 'About you',
      fields: [
        { id: 'intro', type: 'rich_text_field', content: '<h2>Welcome</h2><p>Thanks {{name}} for joining us today, we are glad.</p>' },
        { id: 'name', type: 'text_input_field', label: 'Name', required: true },
        { id: 'g1', type: 'grid_field', columnWidths: [50, 50] },
        { id: 'email', type: 'email_field', label: 'Email', required: false, gridId: 'g1', gridColumn: 0 },
        { id: 'phone', type: 'phone_number_field', label: 'Phone', required: false, gridId: 'g1', gridColumn: 1 },
        { id: 'city', type: 'text_input_field', label: 'City', required: false },
      ],
    },
    { id: 'p2', title: 'More', fields: [{ id: 'notes', type: 'text_area_field', label: 'Notes', required: false }] },
  ],
});

const ctx = { messages: [], toolCallId: 't' } as any;
const tools = (opts: Record<string, unknown> = {}, s: any = schema()) =>
  createFormEditTools(s, { toolTier: 'full', ...opts }) as any;

describe('richTextContentError', () => {
  it('accepts headings, paragraphs, lists, emphasis and safe links', () => {
    expect(richTextContentError('<h2>Hi</h2><p><strong>Bold</strong> <em>it</em> <a href="https://x.com">link</a></p><ul><li>a</li></ul>')).toBeNull();
    expect(richTextContentError('<p>Mail <a href="mailto:a@b.co">us</a><br/></p>')).toBeNull();
  });

  it('rejects other tags, attributes, unsafe links and empty content', () => {
    expect(richTextContentError('<script>alert(1)</script>')).toMatch(/<script> is not allowed/);
    expect(richTextContentError('<img src="x" onerror="y">')).toMatch(/<img> is not allowed/);
    expect(richTextContentError('<p onclick="x">a</p>')).toMatch(/must not have attributes/);
    expect(richTextContentError('<a href="javascript:alert(1)">a</a>')).toMatch(/https/);
    expect(richTextContentError('<p>  </p>')).toMatch(/empty/);
  });

  it('snippets the visible text', () => {
    expect(richTextSnippet('<h2>Welcome</h2><p>Hello &amp; goodbye</p>')).toBe('Welcome Hello & goodbye');
    expect(richTextSnippet(`<p>${'a'.repeat(60)}</p>`)).toHaveLength(41);
  });

  it('finds dropped recall tokens', () => {
    expect(droppedRecallTokens('Hi {{name}}', '<p>Hi there</p>')).toEqual(['name']);
    expect(droppedRecallTokens('Hi {{name}}', '<p>Hello {{name}}</p>')).toEqual([]);
  });
});

describe('snapshot (buildEphemeralContext)', () => {
  it('shows rich text, grids and grid children compactly', () => {
    const context = buildEphemeralContext('p1', schema());
    expect(context).toContain('intro|richtext|"Welcome Thanks {{name}} for joining us t…"');
    expect(context).toContain('g1|grid(2 cols: 50/50), email|email|"Email"|opt@g1:1, phone|phone|"Phone"|opt@g1:2, city|text|"City"|opt');
  });

  it('summarises layout blocks on large forms without listing them', () => {
    const many = Array.from({ length: SNAPSHOT_FIELD_THRESHOLD + 1 }, (_, i) => ({ id: `f${i}`, type: 'text_input_field', label: `Q${i}` }));
    const big = { pages: [{ id: 'p1', title: 'Big', fields: [{ id: 'g1', type: 'grid_field', columnWidths: [50, 50] }, { id: 'r1', type: 'rich_text_field', content: '<p>x</p>' }, ...many] }] };
    const context = buildEphemeralContext('p1', big);
    expect(context).toContain(`(${many.length}f+2layout,id:p1)`);
    expect(context).toContain('Large form');
  });
});

describe('tool tiers', () => {
  it('offers rich text in core, grid tools only in full', () => {
    const core = Object.keys(createFormEditTools(schema(), { toolTier: 'core' }));
    expect(core).toEqual(expect.arrayContaining(['addRichText', 'updateRichText']));
    expect(core).not.toContain('createGrid');
    expect(Object.keys(tools())).toEqual(expect.arrayContaining(['createGrid', 'placeFieldsInGrid', 'removeFromGrid']));
  });
});

describe('addRichText / updateRichText', () => {
  it('returns an ADD_RICH_TEXT op', async () => {
    const result = await tools().addRichText.execute({ pageId: 'p1', insertAfterFieldId: 'name', content: '<h2>Contact</h2>' }, ctx);
    expect(result).toEqual({ type: 'ADD_RICH_TEXT', pageId: 'p1', insertAfterFieldId: 'name', content: '<h2>Contact</h2>' });
  });

  it('puts the block in a grid column (1-based in, 0-based out)', async () => {
    const result = await tools().addRichText.execute({ pageId: 'p1', insertAfterFieldId: null, content: '<p>Tip</p>', gridId: 'g1', column: 2 }, ctx);
    expect(result).toMatchObject({ type: 'ADD_RICH_TEXT', gridId: 'g1', gridColumn: 1, insertAfterFieldId: null });
  });

  it('refuses unsafe HTML and unknown pages', async () => {
    expect(await tools().addRichText.execute({ pageId: 'p1', insertAfterFieldId: null, content: '<iframe src="x"></iframe>' }, ctx)).toHaveProperty('error');
    expect(await tools().addRichText.execute({ pageId: 'nope', insertAfterFieldId: null, content: '<p>a</p>' }, ctx)).toHaveProperty('error');
  });

  it('updates a rich text block but keeps recall tokens', async () => {
    const t = tools();
    expect(await t.updateRichText.execute({ fieldId: 'intro', content: '<p>Hello {{name}}!</p>' }, ctx)).toEqual({
      type: 'UPDATE_RICH_TEXT', pageId: 'p1', fieldId: 'intro', content: '<p>Hello {{name}}!</p>',
    });
    const dropped = await t.updateRichText.execute({ fieldId: 'intro', content: '<p>Hello!</p>' }, ctx);
    expect(dropped.error).toMatch(/\{\{name\}\}/);
    expect(await t.updateRichText.execute({ fieldId: 'name', content: '<p>x</p>' }, ctx)).toHaveProperty('error');
  });

  it('getField returns the full rich text content and grid membership', async () => {
    const t = tools();
    expect(await t.getField.execute({ fieldId: 'intro' }, ctx)).toMatchObject({ content: expect.stringContaining('{{name}}') });
    expect(await t.getField.execute({ fieldId: 'phone' }, ctx)).toMatchObject({ gridId: 'g1', column: 2 });
  });
});

describe('createGrid + addField in the same turn', () => {
  it('creates a grid with a pre-generated id that addField can target', async () => {
    const t = tools();
    const grid = await t.createGrid.execute({ pageId: 'p2', insertAfterFieldId: null, columns: 3, columnWidths: [40, 30, 30] }, ctx);
    expect(grid).toMatchObject({ type: 'CREATE_GRID', pageId: 'p2', columnWidths: [40, 30, 30] });
    expect(grid.gridId).toMatch(/^g/);
    const field = await t.addField.execute(
      { pageId: 'p2', insertAfterFieldId: 'notes', fieldType: 'text', label: 'Zip', required: false, placeholder: null, options: null, gridId: grid.gridId, column: 3 },
      ctx
    );
    expect(field).toMatchObject({ type: 'ADD_FIELD', gridId: grid.gridId, gridColumn: 2, insertAfterFieldId: null });
    expect(field).not.toHaveProperty('column');
  });

  it('defaults to equal widths and validates input', async () => {
    const t = tools();
    expect(await t.createGrid.execute({ pageId: 'p1', insertAfterFieldId: 'name', columns: 2, columnWidths: null }, ctx)).toMatchObject({ columnWidths: [50, 50] });
    expect(await t.createGrid.execute({ pageId: 'p1', insertAfterFieldId: null, columns: 2, columnWidths: [60, 30] }, ctx)).toHaveProperty('error');
    expect(await t.createGrid.execute({ pageId: 'p1', insertAfterFieldId: null, columns: 3, columnWidths: [50, 50] }, ctx)).toHaveProperty('error');
  });

  it('refuses a column outside the grid and a grid on another page', async () => {
    const t = tools();
    const base = { insertAfterFieldId: null, fieldType: 'text', label: 'X', required: false, placeholder: null, options: null };
    expect(await t.addField.execute({ ...base, pageId: 'p1', gridId: 'g1', column: 3 }, ctx)).toHaveProperty('error');
    expect(await t.addField.execute({ ...base, pageId: 'p2', gridId: 'g1', column: 1 }, ctx)).toHaveProperty('error');
  });

  it('refuses grid authoring when the builder flag is off', async () => {
    const t = tools({ gridLayoutEnabled: false });
    expect((await t.createGrid.execute({ pageId: 'p1', insertAfterFieldId: null, columns: 2 }, ctx)).error).toMatch(/not available/);
    expect(await t.placeFieldsInGrid.execute({ gridId: 'g1', assignments: [{ fieldId: 'city', column: 1 }] }, ctx)).toHaveProperty('error');
    // Rich text is not behind the grid flag
    expect(await t.addRichText.execute({ pageId: 'p1', insertAfterFieldId: null, content: '<p>a</p>' }, ctx)).toHaveProperty('type', 'ADD_RICH_TEXT');
  });
});

describe('placeFieldsInGrid / removeFromGrid', () => {
  it('places fields (including one from another page) with 0-based columns', async () => {
    const result = await tools().placeFieldsInGrid.execute({ gridId: 'g1', assignments: [{ fieldId: 'city', column: 1 }, { fieldId: 'notes', column: 2 }] }, ctx);
    expect(result).toEqual({
      type: 'PLACE_IN_GRID', pageId: 'p1', gridId: 'g1',
      assignments: [{ fieldId: 'city', gridColumn: 0 }, { fieldId: 'notes', gridColumn: 1 }],
    });
  });

  it('refuses a grid inside a grid, a bad column, or an unknown field, changing nothing', async () => {
    const t = tools();
    const nested = await t.createGrid.execute({ pageId: 'p1', insertAfterFieldId: null, columns: 2 }, ctx);
    expect(await t.placeFieldsInGrid.execute({ gridId: 'g1', assignments: [{ fieldId: nested.gridId, column: 1 }] }, ctx)).toHaveProperty('error');
    expect(await t.placeFieldsInGrid.execute({ gridId: 'g1', assignments: [{ fieldId: 'city', column: 1 }, { fieldId: 'name', column: 5 }] }, ctx)).toHaveProperty('error');
    expect(await t.placeFieldsInGrid.execute({ gridId: 'g1', assignments: [{ fieldId: 'nope', column: 1 }] }, ctx)).toHaveProperty('error');
    // city was not moved by the rejected call
    expect(await t.getField.execute({ fieldId: 'city' }, ctx)).not.toHaveProperty('gridId');
  });

  it('takes a field out, or ungroups a whole grid', async () => {
    const t = tools();
    expect(await t.removeFromGrid.execute({ fieldIds: ['email'] }, ctx)).toEqual({
      type: 'REMOVE_FROM_GRID', items: [{ pageId: 'p1', fieldId: 'email', kind: 'field' }],
    });
    expect(await t.removeFromGrid.execute({ fieldIds: ['g1'] }, ctx)).toEqual({
      type: 'REMOVE_FROM_GRID', items: [{ pageId: 'p1', fieldId: 'g1', kind: 'grid' }],
    });
    expect(await t.removeFromGrid.execute({ fieldIds: ['city'] }, ctx)).toHaveProperty('error');
  });
});

describe('removeFields on layout blocks', () => {
  it('lists a grid and every question inside it, and names rich text', async () => {
    const result = await tools().removeFields.execute({ fieldIds: ['g1', 'intro'] }, ctx);
    expect(result).toEqual({
      type: 'PROPOSE_DELETE_FIELDS',
      fields: [
        { fieldId: 'g1', label: 'g1', responseCount: 0, kind: 'grid', columns: 2 },
        { fieldId: 'email', label: 'Email', responseCount: 0 },
        { fieldId: 'phone', label: 'Phone', responseCount: 0 },
        { fieldId: 'intro', label: expect.stringMatching(/^Welcome/), responseCount: 0, kind: 'richtext' },
      ],
    });
  });

  it('never lets a grid or rich text trigger a condition', async () => {
    const result = await tools().upsertConditionRule.execute({
      combinator: 'all',
      terms: [{ field: 'g1', operator: 'isFilled' }],
      actions: [{ type: 'requireField', fields: ['City'] }],
      rationale: 'r',
    }, ctx);
    expect(result).toHaveProperty('error');
    const rich = await tools().upsertConditionRule.execute({
      combinator: 'all',
      terms: [{ field: 'intro', operator: 'isFilled' }],
      actions: [{ type: 'requireField', fields: ['City'] }],
      rationale: 'r',
    }, ctx);
    expect(rich).toHaveProperty('error');
  });
});
