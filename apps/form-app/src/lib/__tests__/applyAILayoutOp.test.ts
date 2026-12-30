/**
 * AI layout ops (rich text + grid) applied through the real builder store against a real Y.Doc,
 * so the grid invariants are the store's own (docs/grid-layout-strategy.md §7.4).
 */
jest.unmock('@dculus/types');
jest.unmock('zustand');
let mockGridEnabled = true;
jest.mock('../config', () => ({
  getApiBaseUrl: () => 'http://localhost:4000',
  getWebSocketUrl: () => '',
  isCardFormsEnabled: () => true,
  isGridLayoutEnabled: () => mockGridEnabled,
}));
jest.mock('../../lib/config', () => ({
  getApiBaseUrl: () => 'http://localhost:4000',
  getWebSocketUrl: () => '',
  isCardFormsEnabled: () => true,
  isGridLayoutEnabled: () => mockGridEnabled,
}));
jest.mock('../auth-client', () => ({ getBearerToken: () => '' }));
jest.mock('@dculus/ui', () => ({ toastError: jest.fn() }));

import * as Y from 'yjs';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { create } = require('zustand') as typeof import('zustand');
import { FieldType, buildPageTree, deserializeFormField, type FormField } from '@dculus/types';
import { createYJSFieldMap } from '../../store/helpers/fieldHelpers';
import { extractFieldData, type FieldData } from '../../store/collaboration/CollaborationManager';
import { createFieldsSlice } from '../../store/slices/fieldsSlice';
import { createPagesSlice } from '../../store/slices/pagesSlice';
import { applyAIOp } from '../applyAIOp';
import { sanitizeAIRichText } from '../applyAILayoutOp';

(global as any).fetch = jest.fn(() => Promise.resolve({ ok: true }));

const q = (id: string, extra: Partial<FieldData> = {}): FieldData => ({
  id,
  type: FieldType.TEXT_INPUT_FIELD,
  label: id,
  required: false,
  placeholder: '',
  defaultValue: '',
  prefix: '',
  hint: '',
  ...extra,
});
const gridData = (id: string, widths = [50, 50]): FieldData => ({ id, type: FieldType.GRID_FIELD, columnWidths: widths });
const richData = (id: string, content: string): FieldData => ({ id, type: FieldType.RICH_TEXT_FIELD, content } as FieldData);

function seed(pages: Record<string, FieldData[]>) {
  const ydoc = new Y.Doc();
  const pagesArray = new Y.Array<Y.Map<any>>();
  ydoc.getMap('formSchema').set('pages', pagesArray);
  Object.entries(pages).forEach(([id, fields], order) => {
    const pageMap = new Y.Map();
    pageMap.set('id', id);
    pageMap.set('title', id);
    pageMap.set('order', order);
    const fieldsArray = new Y.Array<Y.Map<any>>();
    fields.forEach((f) => fieldsArray.push([createYJSFieldMap(f)]));
    pageMap.set('fields', fieldsArray);
    pagesArray.push([pageMap]);
  });

  const fieldsOf = (pageId: string): Y.Array<Y.Map<any>> =>
    pagesArray.toArray().find((p) => p.get('id') === pageId)!.get('fields');
  const live = (pageId: string): FormField[] =>
    fieldsOf(pageId)
      .toArray()
      .map((m) => extractFieldData(m))
      .filter((d) => !d.deleted)
      .map((d) => deserializeFormField(d)!);

  const store = create<any>()((set, get) => ({
    _getYDoc: () => ydoc,
    _isYJSReady: () => true,
    selectedFieldId: null,
    setSelection: jest.fn(),
    setSelectedPage: () => undefined,
    setAIHighlightedFieldId: jest.fn(), syncFromYDoc: jest.fn(),
    ...createFieldsSlice(set, get),
    ...createPagesSlice(set, get),
    pages: Object.keys(pages).map((id) => ({ id })),
  }));

  // applyAIOp reads `pages` like the builder store, which mirrors the live Y.Doc
  const adapter = new Proxy({} as any, {
    get: (_, key) =>
      key === 'pages'
        ? Object.keys(pages).map((id) => ({ id, fields: live(id) }))
        : (store.getState() as any)[key],
  });

  const layout = (pageId: string) =>
    buildPageTree(live(pageId)).map((node) =>
      node.kind === 'field' ? node.field.id : { [node.grid.id]: node.columns.map((c) => c.fields.map((f) => f.id)) }
    );
  return { adapter, layout, live };
}

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
beforeEach(() => {
  mockGridEnabled = true;
});

describe('CREATE_GRID + ADD_FIELD with gridId + PLACE_IN_GRID', () => {
  it('creates the grid after the anchor with the AI id and custom widths, then fills its columns', () => {
    const { adapter, layout, live } = seed({ p1: [q('name'), q('email'), q('phone'), q('bottom')], p2: [q('far')] });

    applyAIOp({ type: 'CREATE_GRID', pageId: 'p1', gridId: 'gAI', insertAfterFieldId: 'name', columnWidths: [60, 40] }, adapter);
    expect(layout('p1')).toEqual(['name', { gAI: [[], []] }, 'email', 'phone', 'bottom']);
    expect((live('p1').find((f) => f.id === 'gAI') as any).columnWidths).toEqual([60, 40]);

    applyAIOp({ type: 'PLACE_IN_GRID', pageId: 'p1', gridId: 'gAI', assignments: [{ fieldId: 'email', gridColumn: 0 }, { fieldId: 'phone', gridColumn: 1 }, { fieldId: 'far', gridColumn: 1 }] }, adapter);
    expect(layout('p1')).toEqual(['name', { gAI: [['email'], ['phone', 'far']] }, 'bottom']);
    expect(layout('p2')).toEqual([]);

    applyAIOp({ type: 'ADD_FIELD', pageId: 'p1', insertAfterFieldId: null, fieldType: 'text', label: 'Zip', required: false, placeholder: null, options: null, gridId: 'gAI', gridColumn: 0 }, adapter);
    const zip = live('p1').find((f) => (f as any).label === 'Zip')!;
    expect(layout('p1')).toEqual(['name', { gAI: [['email', zip.id], ['phone', 'far']] }, 'bottom']);
  });

  it('appends a grid at the end when there is no anchor and splits equally', () => {
    const { adapter, layout, live } = seed({ p1: [q('a')] });
    applyAIOp({ type: 'CREATE_GRID', pageId: 'p1', gridId: 'g3', insertAfterFieldId: null, columnWidths: [34, 33, 33] }, adapter);
    expect(layout('p1')).toEqual(['a', { g3: [[], [], []] }]);
    expect((live('p1')[1] as any).columnWidths).toHaveLength(3);
  });

  it('does nothing when grid layout is disabled in the builder', () => {
    mockGridEnabled = false;
    const { adapter, layout } = seed({ p1: [q('a'), q('b')] });
    applyAIOp({ type: 'CREATE_GRID', pageId: 'p1', gridId: 'g1', insertAfterFieldId: null, columnWidths: [50, 50] }, adapter);
    expect(layout('p1')).toEqual(['a', 'b']);
  });

  it('never nests a grid inside a grid', () => {
    const { adapter, layout } = seed({ p1: [gridData('g1'), gridData('g2')] });
    applyAIOp({ type: 'PLACE_IN_GRID', pageId: 'p1', gridId: 'g1', assignments: [{ fieldId: 'g2', gridColumn: 0 }] }, adapter);
    expect(layout('p1')).toEqual([{ g1: [[], []] }, { g2: [[], []] }]);
  });
});

describe('REMOVE_FROM_GRID', () => {
  const page = () =>
    seed({
      p1: [q('top'), gridData('g1'), q('a', { gridId: 'g1', gridColumn: 0 }), q('b', { gridId: 'g1', gridColumn: 1 }), q('bottom')],
    });

  it('moves a child out to right after its grid block', () => {
    const { adapter, layout } = page();
    applyAIOp({ type: 'REMOVE_FROM_GRID', items: [{ pageId: 'p1', fieldId: 'a', kind: 'field' }] }, adapter);
    expect(layout('p1')).toEqual(['top', { g1: [[], ['b']] }, 'a', 'bottom']);
  });

  it('ungroups a whole grid, keeping its questions in place', () => {
    const { adapter, layout } = page();
    applyAIOp({ type: 'REMOVE_FROM_GRID', items: [{ pageId: 'p1', fieldId: 'g1', kind: 'grid' }] }, adapter);
    expect(layout('p1')).toEqual(['top', 'a', 'b', 'bottom']);
  });

  it('a confirmed delete of a grid removes its children too (no orphans)', () => {
    const { adapter, layout } = page();
    adapter.removeField('p1', 'g1');
    expect(layout('p1')).toEqual(['top', 'bottom']);
  });
});

describe('rich text ops', () => {
  it('adds a sanitized rich text block after the anchor', () => {
    const { adapter, layout, live } = seed({ p1: [q('a'), q('b')] });
    applyAIOp({ type: 'ADD_RICH_TEXT', pageId: 'p1', insertAfterFieldId: 'a', content: '<h2 onclick="x">Hi</h2><script>alert(1)</script><p>Text</p>' }, adapter);
    const fields = live('p1');
    expect(fields.map((f) => f.type)).toEqual([FieldType.TEXT_INPUT_FIELD, FieldType.RICH_TEXT_FIELD, FieldType.TEXT_INPUT_FIELD]);
    expect((fields[1] as any).content).toBe('<h2>Hi</h2><p>Text</p>');
    expect(layout('p1')).toHaveLength(3);
  });

  it('adds a rich text block into a grid column', () => {
    const { adapter, layout, live } = seed({ p1: [gridData('g1'), q('a', { gridId: 'g1', gridColumn: 0 })] });
    applyAIOp({ type: 'ADD_RICH_TEXT', pageId: 'p1', insertAfterFieldId: null, content: '<p>Tip</p>', gridId: 'g1', gridColumn: 1 }, adapter);
    const rich = live('p1').find((f) => f.type === FieldType.RICH_TEXT_FIELD)!;
    expect(layout('p1')).toEqual([{ g1: [['a'], [rich.id]] }]);
  });

  it('updates a rich text block but never drops recall tokens', () => {
    const { adapter, live } = seed({ p1: [q('name'), richData('r1', '<p>Hi {{name}}</p>')] });
    applyAIOp({ type: 'UPDATE_RICH_TEXT', pageId: 'p1', fieldId: 'r1', content: '<p>Hello there</p>' }, adapter);
    expect((live('p1')[1] as any).content).toBe('<p>Hi {{name}}</p>');
    applyAIOp({ type: 'UPDATE_RICH_TEXT', pageId: 'p1', fieldId: 'r1', content: '<p>Hello <strong>{{name}}</strong></p>' }, adapter);
    expect((live('p1')[1] as any).content).toBe('<p>Hello <strong>{{name}}</strong></p>');
  });

  it('refuses to turn a question into rich text', () => {
    const { adapter, live } = seed({ p1: [q('name')] });
    applyAIOp({ type: 'UPDATE_RICH_TEXT', pageId: 'p1', fieldId: 'name', content: '<p>x</p>' }, adapter);
    expect((live('p1')[0] as any).content).toBeUndefined();
  });

  it('keeps only the allowed tags and safe links', () => {
    expect(sanitizeAIRichText('<a href="javascript:alert(1)">x</a><a href="https://a.co" target="_blank">y</a><img src=x>'))
      .toBe('<a>x</a><a href="https://a.co">y</a>');
  });
});
