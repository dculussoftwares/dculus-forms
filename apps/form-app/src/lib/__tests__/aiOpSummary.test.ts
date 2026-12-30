import { summarizeOps, type SummaryTranslate } from '../aiOpSummary';
import en from '../../locales/en/aiEditDrawer.json';
import ta from '../../locales/ta/aiEditDrawer.json';

/** Stand-in for useTranslation('aiEditDrawer').t over one locale file; unknown keys come back as the key. */
function translatorFor(messages: Record<string, unknown>): SummaryTranslate {
  return (key, options) => {
    const found = key.split('.').reduce<unknown>(
      (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
      messages
    );
    if (typeof found !== 'string') return key;
    return Object.entries(options?.values ?? {}).reduce(
      (text, [token, value]) => text.replace(new RegExp(`{{\\s*${token}\\s*}}`, 'g'), String(value)),
      found
    );
  };
}
const tEn = translatorFor(en);
const tTa = translatorFor(ta);
const add = (label: string, pageId = 'p1') => ({ type: 'ADD_FIELD', pageId, fieldId: `id-${label}`, label });

const EVERY_OP: any[] = [
  add('Email'),
  { type: 'BATCH', ops: [add('A', 'p2'), add('B', 'p2')] },
  { type: 'BATCH', ops: ['A', 'B', 'C', 'D', 'E', 'F'].map((name) => add(name, 'p3')) },
  { type: 'ADD_PAGE', pageId: 'p2', title: 'Payment' },
  { type: 'ADD_RICH_TEXT', fieldId: 'r' },
  { type: 'CREATE_GRID', pageId: 'p1', columnWidths: [50, 50] },
  { type: 'ADD_CONDITION_RULE', summary: 'If A' },
  { type: 'CHANGE_CONDITION_RULE', summary: 'If A' },
  { type: 'UPDATE_FIELDS', fieldIds: ['a'] },
  { type: 'UPDATE_FIELDS_BATCH', items: [{ fieldId: 'a' }, { fieldId: 'b' }] },
  { type: 'RELOCATE_FIELD', mode: 'copy', newFieldId: 'n' },
  { type: 'RELOCATE_FIELD', mode: 'move', fieldId: 'a' },
  { type: 'REORDER', scope: 'pages' },
  { type: 'REORDER', scope: 'fields', pageId: 'p1' },
  { type: 'RENAME_PAGE', pageId: 'p1', newTitle: 'Start' },
  { type: 'UPDATE_RICH_TEXT', fieldId: 'r' },
  { type: 'PLACE_IN_GRID', pageId: 'p1' },
  { type: 'REMOVE_FROM_GRID', items: [{ fieldId: 'a' }] },
  { type: 'SET_THANK_YOU_MESSAGE' },
  { type: 'UPDATE_LAYOUT', content: '<p>Hi</p>', tokens: {} },
  { type: 'REMOVE_FIELDS' },
];

describe('summarizeOps', () => {
  it.each([['English', tEn], ['Tamil', tTa]])('has a finished %s label for every operation', (_name, t) => {
    for (const op of EVERY_OP) {
      const rows = summarizeOps([op], t);
      expect(rows.length).toBeGreaterThan(0);
      for (const { label } of rows) {
        expect(label).not.toMatch(/^change\./);
        expect(label).not.toMatch(/{{/);
        if (t === tTa) expect(label).toMatch(/[஀-௿]/);
      }
    }
  });

  it('folds the fields added to one page into one row that names the first four', () => {
    const rows = summarizeOps([add('Name'), add('Far', 'p2'), { type: 'BATCH', ops: ['B', 'C', 'D', 'E'].map((name) => add(name)) }], tEn);
    expect(rows).toHaveLength(2);
    expect(rows[0].label).toContain('5');
    expect(rows[0].label).toContain('Name, B, C, D');
    expect(rows[0].label).not.toContain(', E');
    expect(rows[0].target).toEqual({ tab: 'content', select: { kind: 'field', fieldId: 'id-Name' } });
  });

  it('counts moved fields once and shows labels the way the owner reads them', () => {
    const move = (fieldId: string) => ({ type: 'RELOCATE_FIELD', mode: 'move', fieldId });
    const rows = summarizeOps([move('a'), move('b'), add('Hi {{f1}}')], tEn, (label) => label.replace('{{f1}}', '[Name]'));
    expect(rows.map((row) => row.label)).toEqual([expect.stringContaining('Hi [Name]'), expect.stringContaining('2')]);
  });

  it('leaves out cards, reads and anything malformed', () => {
    expect(summarizeOps([{ type: 'PROPOSE_DELETE_PAGE' }, { fields: [] }, undefined, null, { type: 'BATCH' }], tEn)).toEqual([]);
  });
});
