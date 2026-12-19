import type { ConditionalRule, FormPage } from '@dculus/types';
import { analyzePublishReadiness, hasNoRealOptions, isRichTextPlaceholder } from '../publishReadiness';
import { getPageDeleteImpact, pageDeleteMessage } from '../pageDeleteImpact';

const pagesOf = (raw: Array<{ id: string; fields: Array<Record<string, unknown>> }>) =>
  raw as unknown as FormPage[];

const ids = (pages: FormPage[], opts: { conditions?: ConditionalRule[]; quizEnabled?: boolean } = {}) =>
  analyzePublishReadiness({ pages, ...opts }).map((issue) => issue.id);

describe('analyzePublishReadiness', () => {
  it('is clean for a finished form', () => {
    const pages = pagesOf([
      {
        id: 'p1',
        fields: [
          { id: 'a', type: 'text_input_field', label: 'Your name' },
          { id: 'b', type: 'radio_field', label: 'Plan', options: ['Free', 'Pro'] },
        ],
      },
    ]);
    expect(ids(pages)).toEqual([]);
  });

  it('flags the untouched rich text placeholder and empty rich text', () => {
    expect(isRichTextPlaceholder('<p>Enter your rich text content here...</p>')).toBe(true);
    expect(isRichTextPlaceholder('<p></p>')).toBe(true);
    expect(isRichTextPlaceholder('<p>Welcome!</p>')).toBe(false);
    const pages = pagesOf([
      { id: 'p1', fields: [{ id: 'r', type: 'rich_text_field', content: '<p>Enter your rich text content here...</p>' }] },
    ]);
    expect(ids(pages)).toEqual(['richTextPlaceholder']);
  });

  it('flags empty grids but not grids with children', () => {
    const empty = pagesOf([{ id: 'p1', fields: [{ id: 'g', type: 'grid_field', columnWidths: [50, 50] }] }]);
    expect(ids(empty)).toContain('emptyGrids');
    const filled = pagesOf([
      {
        id: 'p1',
        fields: [
          { id: 'g', type: 'grid_field', columnWidths: [50, 50] },
          { id: 'c', type: 'text_input_field', label: 'City', gridId: 'g', gridColumn: 0 },
        ],
      },
    ]);
    expect(ids(filled)).not.toContain('emptyGrids');
  });

  it('flags choice fields with no or starter options', () => {
    expect(hasNoRealOptions([])).toBe(true);
    expect(hasNoRealOptions(['Option 1', 'Option 2', 'Option 3'])).toBe(true);
    expect(hasNoRealOptions(['Option 1', 'Red'])).toBe(false);
    const pages = pagesOf([
      { id: 'p1', fields: [{ id: 's', type: 'select_field', label: 'Colour', options: ['Option 1', 'Option 2'] }] },
    ]);
    expect(ids(pages)).toEqual(['defaultOptions']);
  });

  it('flags default type labels and empty pages', () => {
    const pages = pagesOf([
      { id: 'p1', fields: [{ id: 'a', type: 'slider_field', label: 'Slider' }] },
      { id: 'p2', fields: [] },
    ]);
    expect(ids(pages).sort()).toEqual(['defaultLabels', 'emptyPages']);
  });

  it('flags a checkbox minimum above its option count', () => {
    const pages = pagesOf([
      {
        id: 'p1',
        fields: [
          {
            id: 'c',
            type: 'checkbox_field',
            label: 'Pick',
            options: ['A', 'B'],
            validation: { required: false, minSelections: 3 },
          },
        ],
      },
    ]);
    expect(ids(pages)).toEqual(['checkboxMinSelections']);
  });

  it('flags logic problems', () => {
    const pages = pagesOf([{ id: 'p1', fields: [{ id: 'a', type: 'text_input_field', label: 'Name' }] }]);
    const broken: ConditionalRule = {
      id: 'r',
      enabled: true,
      combinator: 'all',
      terms: [{ fieldId: 'gone', operator: 'isFilled' }],
      actions: [{ type: 'hideField', fieldIds: ['a'] }],
    };
    expect(ids(pages, { conditions: [broken] })).toEqual(['logicIssues']);
  });

  it('flags unkeyed quiz questions but not manual Long Text', () => {
    const pages = pagesOf([
      {
        id: 'p1',
        fields: [
          { id: 'a', type: 'radio_field', label: 'Capital of France?', options: ['Paris', 'Rome'] },
          { id: 'b', type: 'text_area_field', label: 'Explain your answer' },
        ],
      },
    ]);
    const result = analyzePublishReadiness({ pages, quizEnabled: true });
    expect(result).toEqual([{ id: 'quizUnkeyed', count: 1 }]);
    expect(ids(pages, { quizEnabled: false })).toEqual([]);
  });
});

describe('getPageDeleteImpact', () => {
  const pages = pagesOf([
    { id: 'p1', fields: [{ id: 'a', type: 'text_input_field' }, { id: 'b', type: 'text_input_field' }] },
    { id: 'p2', fields: [{ id: 'c', type: 'text_input_field' }] },
  ]);
  const rules: ConditionalRule[] = [
    {
      id: 'r1',
      enabled: true,
      combinator: 'all',
      terms: [{ fieldId: 'a', operator: 'isFilled' }],
      actions: [{ type: 'hideField', fieldIds: ['c'] }],
    },
    {
      id: 'r2',
      enabled: true,
      combinator: 'all',
      terms: [{ fieldId: 'c', operator: 'isFilled' }],
      actions: [{ type: 'showPage', pageId: 'p2' }],
    },
  ];

  it('counts fields and the rules that touch the page', () => {
    expect(getPageDeleteImpact(pages[0], rules)).toEqual({ fieldCount: 2, ruleCount: 1 });
    expect(getPageDeleteImpact(pages[1], rules)).toEqual({ fieldCount: 1, ruleCount: 2 });
  });

  it('builds the confirmation text from the impact', () => {
    const t = (key: string, o?: { values?: Record<string, string | number> }) =>
      `${key}:${JSON.stringify(o?.values ?? {})}`;
    expect(pageDeleteMessage(t, 'P', { fieldCount: 0, ruleCount: 0 })).toContain('deleteDialog.message');
    const withRules = pageDeleteMessage(t, 'P', { fieldCount: 2, ruleCount: 1 });
    expect(withRules).toContain('messageWithFields');
    expect(withRules).toContain('rulesNote');
  });
});
