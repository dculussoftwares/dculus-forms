import { describe, it, expect } from 'vitest';
import { deserializeFormSchema, FieldType } from '@dculus/types';
import { fileNameFromKey, listAnsweredQuestions } from './answerFormat';

const field = (id: string, type: FieldType, label: string, extra: Record<string, unknown> = {}) => ({
  id,
  type,
  label,
  defaultValue: '',
  prefix: '',
  hint: '',
  placeholder: '',
  validation: { required: false, type: FieldType.FILLABLE_FORM_FIELD },
  ...extra,
});

const schema = deserializeFormSchema({
  pages: [
    {
      id: 'p1',
      title: 'Page 1',
      order: 0,
      fields: [
        field('name', FieldType.TEXT_INPUT_FIELD, 'Name'),
        field('tags', FieldType.CHECKBOX_FIELD, 'Tags', { options: ['a', 'b'] }),
        field('cv', FieldType.FILE_UPLOAD_FIELD, 'CV'),
        { id: 'intro', type: FieldType.RICH_TEXT_FIELD, content: '<p>Hi</p>' },
        field('source', FieldType.HIDDEN_FIELD, 'Source', { paramName: 'utm_source' }),
      ],
    },
    { id: 'p2', title: 'Page 2', order: 1, fields: [field('age', FieldType.NUMBER_FIELD, 'Age')] },
  ],
  layout: {},
  isShuffleEnabled: false,
});

const labels = { yes: 'Yes', no: 'No' };

describe('listAnsweredQuestions', () => {
  it('lists every question in form order with its formatted answer', () => {
    expect(
      listAnsweredQuestions(
        schema,
        { name: 'Ada', tags: ['a', 'b'], cv: ['forms/f1/1712345678901-0f8fad5b-d9cb-469f-a165-70867728950e-cv.pdf'] },
        labels
      )
    ).toEqual([
      { fieldId: 'name', label: 'Name', answer: 'Ada' },
      { fieldId: 'tags', label: 'Tags', answer: 'a, b' },
      { fieldId: 'cv', label: 'CV', answer: 'cv.pdf' },
      { fieldId: 'age', label: 'Age', answer: null },
    ]);
  });

  it('never shows the respondent a hidden field', () => {
    const answers = listAnsweredQuestions(schema, { source: 'newsletter' }, labels);
    expect(answers.map((q) => q.fieldId)).not.toContain('source');
  });

  it('treats blanks as unanswered', () => {
    const answers = listAnsweredQuestions(schema, { name: '', tags: [], age: 0 }, labels);
    expect(answers.map((q) => q.answer)).toEqual([null, null, null, '0']);
  });
});

describe('fileNameFromKey', () => {
  it('strips the folder and upload prefix', () => {
    expect(fileNameFromKey('a/b/1712345678901-0f8fad5b-d9cb-469f-a165-70867728950e-report.pdf')).toBe('report.pdf');
    expect(fileNameFromKey('plain.txt')).toBe('plain.txt');
  });

  it('shows a question that quotes an earlier answer as the respondent saw it', () => {
    const recallSchema = deserializeFormSchema({
      pages: [
        {
          id: 'p1',
          title: 'Page 1',
          order: 0,
          fields: [
            field('name', FieldType.TEXT_INPUT_FIELD, 'Name'),
            field('source', FieldType.HIDDEN_FIELD, 'Source', { paramName: 'utm_source' }),
            field('why', FieldType.TEXT_INPUT_FIELD, 'Why {{source}}, {{name}}?'),
          ],
        },
      ],
      layout: {},
      isShuffleEnabled: false,
    });
    const rows = listAnsweredQuestions(recallSchema, { name: 'Ada', source: 'ads' }, labels);
    expect(rows.find((row) => row.fieldId === 'why')?.label).toBe('Why ads, Ada?');
  });

  it('does not reveal a later answer when a reference becomes a forward reference', () => {
    const reorderedSchema = deserializeFormSchema({
      pages: [
        {
          id: 'p1',
          title: 'Page 1',
          order: 0,
          fields: [
            field('intro', FieldType.TEXT_INPUT_FIELD, 'Thanks {{later}}!'),
            field('later', FieldType.TEXT_INPUT_FIELD, 'Name'),
          ],
        },
      ],
      layout: {},
      isShuffleEnabled: false,
    });

    const rows = listAnsweredQuestions(reorderedSchema, { later: 'Ada' }, labels);
    expect(rows[0].label).toBe('Thanks!');
  });

  it('resolves a reference to a field hidden by conditional logic as blank', () => {
    const conditionalSchema = deserializeFormSchema({
      pages: [
        {
          id: 'p1',
          title: 'Page 1',
          order: 0,
          fields: [
            field('trigger', FieldType.TEXT_INPUT_FIELD, 'Trigger'),
            field('source', FieldType.TEXT_INPUT_FIELD, 'Source'),
            field('why', FieldType.TEXT_INPUT_FIELD, 'Why {{source}}?'),
          ],
        },
      ],
      layout: {},
      isShuffleEnabled: false,
      conditions: [
        {
          id: 'hide-source',
          enabled: true,
          combinator: 'all',
          terms: [{ fieldId: 'trigger', operator: 'equals', value: 'hide' }],
          actions: [{ type: 'hideField', fieldIds: ['source'] }],
        },
      ],
    });

    const rows = listAnsweredQuestions(
      conditionalSchema,
      { trigger: 'hide', source: 'secret' },
      labels
    );

    expect(rows.find((row) => row.fieldId === 'why')?.label).toBe('Why?');
  });

  it('resolves a reference to a page hidden by conditional logic as blank', () => {
    const conditionalSchema = deserializeFormSchema({
      pages: [
        {
          id: 'p1',
          title: 'Page 1',
          order: 0,
          fields: [field('source', FieldType.TEXT_INPUT_FIELD, 'Source')],
        },
        {
          id: 'p2',
          title: 'Page 2',
          order: 1,
          fields: [field('trigger', FieldType.TEXT_INPUT_FIELD, 'Trigger')],
        },
        {
          id: 'p3',
          title: 'Page 3',
          order: 2,
          fields: [field('why', FieldType.TEXT_INPUT_FIELD, 'Why {{source}}?')],
        },
      ],
      layout: {},
      isShuffleEnabled: false,
      conditions: [
        {
          id: 'hide-source-page',
          enabled: true,
          combinator: 'all',
          terms: [{ fieldId: 'trigger', operator: 'equals', value: 'hide' }],
          actions: [{ type: 'hidePage', pageId: 'p1' }],
        },
      ],
    });

    const rows = listAnsweredQuestions(
      conditionalSchema,
      { source: 'secret', trigger: 'hide' },
      labels
    );

    expect(rows.find((row) => row.fieldId === 'why')?.label).toBe('Why?');
  });
});

describe('listAnsweredQuestions: yes/no and time', () => {
  const s = deserializeFormSchema({
    pages: [
      {
        id: 'p1',
        title: 'P',
        order: 0,
        fields: [
          field('a', FieldType.YES_NO_FIELD, 'Consent', { yesLabel: 'Agree', noLabel: 'Disagree' }),
          field('b', FieldType.YES_NO_FIELD, 'Plain'),
          field('t', FieldType.TIME_FIELD, 'Time', { timeFormat: '24h' }),
          field('u', FieldType.URL_FIELD, 'Site'),
        ],
      },
    ],
    layout: {},
    isShuffleEnabled: false,
  });

  it('shows the field own button text, or the localized Yes / No', () => {
    const rows = listAnsweredQuestions(s, { a: 'no', b: 'yes', t: '14:05', u: 'https://x.com' }, { yes: 'Ama', no: 'Illai' });
    expect(rows.map((r) => r.answer)).toEqual(['Disagree', 'Ama', '14:05', 'https://x.com']);
  });

  it('leaves a blank answer as null', () => {
    const rows = listAnsweredQuestions(s, { a: '', b: '' }, labels);
    expect(rows.map((r) => r.answer)).toEqual([null, null, null, null]);
  });
});
