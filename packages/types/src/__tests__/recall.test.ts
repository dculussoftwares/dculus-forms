import { describe, it, expect } from 'vitest';
import {
  CheckboxField,
  CheckboxFieldValidation,
  FileUploadField,
  FillableFormFieldValidation,
  GridField,
  HiddenField,
  TextInputField,
  TextFieldValidation,
  extractRecallFieldIds,
  findRecallIssues,
  getRecallSourceFields,
  hasRecallTokens,
  parseRecallText,
  replaceRecallTokens,
  resolveLabelForDisplay,
  stripRecallTokens,
  type FormField,
  type FormPage,
} from '../index';

const text = (id: string, label = id) =>
  new TextInputField(id, label, '', '', '', '', new TextFieldValidation(false));
const checkbox = (id: string, label = id) =>
  new CheckboxField(id, label, [], '', '', '', new CheckboxFieldValidation(false), ['A', 'B']);
const hidden = (id: string) =>
  new HiddenField(id, 'Company', '', '', '', '', new FillableFormFieldValidation(false), 'company');
const upload = (id: string) => new FileUploadField(id, 'CV', '', '', new FillableFormFieldValidation(false));
const page = (id: string, fields: FormField[]): FormPage => ({ id, title: id, fields, order: 0 });
const ids = (fields: FormField[]) => fields.map((field) => field.id);

describe('recall tokens', () => {
  it('finds tokens only in the {{fieldId}} shape', () => {
    expect(hasRecallTokens('Hi {{fA1}}!')).toBe(true);
    expect(hasRecallTokens('Hi {{ not an id }}')).toBe(false);
    expect(hasRecallTokens('Hi {name}')).toBe(false);
    expect(hasRecallTokens(undefined)).toBe(false);
  });

  it('splits text into literal parts and references', () => {
    expect(parseRecallText('Thanks {{fName}}, from {{fCo}}')).toEqual([
      { kind: 'text', text: 'Thanks ' },
      { kind: 'ref', fieldId: 'fName', raw: '{{fName}}' },
      { kind: 'text', text: ', from ' },
      { kind: 'ref', fieldId: 'fCo', raw: '{{fCo}}' },
    ]);
    expect(extractRecallFieldIds('{{a}} {{b}} {{a}}')).toEqual(['a', 'b']);
  });

  it('returns text without a token unchanged', () => {
    const label = 'What is {your} name?';
    expect(replaceRecallTokens(label, () => 'X')).toBe(label);
  });

  it('tidies the space a blank answer leaves behind', () => {
    const blank = () => '';
    expect(replaceRecallTokens('Thanks {{fName}}!', blank)).toBe('Thanks!');
    expect(replaceRecallTokens('Thanks {{fName}}, welcome', blank)).toBe('Thanks, welcome');
    expect(replaceRecallTokens('Hi {{fName}} and welcome', blank)).toBe('Hi and welcome');
    expect(replaceRecallTokens('{{fName}} is great', blank)).toBe('is great');
    expect(replaceRecallTokens('Welcome back {{fName}}', blank)).toBe('Welcome back');
    expect(replaceRecallTokens('Nice to meet you, {{fName}}!', blank)).toBe('Nice to meet you!');
    expect(replaceRecallTokens('Welcome back, {{fName}}', blank)).toBe('Welcome back');
    expect(replaceRecallTokens('Hello {{first}} {{last}}!', blank)).toBe('Hello!');
    expect(replaceRecallTokens('Hello {{first}} {{last}}!', (id) => (id === 'first' ? 'Ada' : ''))).toBe(
      'Hello Ada!'
    );
    expect(replaceRecallTokens('Thanks {{fName}}!', () => 'Ada')).toBe('Thanks Ada!');
  });

  it('strips tokens for text that cannot show a live answer', () => {
    expect(stripRecallTokens('Thanks {{fName}}! Which session suits you?')).toBe('Thanks! Which session suits you?');
  });
});

describe('getRecallSourceFields', () => {
  const schema = {
    pages: [
      page('p1', [text('name'), upload('cv'), text('nick')]),
      page('p2', [checkbox('topics'), text('later'), hidden('company')]),
    ],
  };

  it('offers earlier quotable fields and every hidden field', () => {
    expect(ids(getRecallSourceFields(schema, { kind: 'field', fieldId: 'later' }))).toEqual([
      'name',
      'nick',
      'topics',
      'company',
    ]);
  });

  it('never offers the field itself or later fields', () => {
    expect(ids(getRecallSourceFields(schema, { kind: 'field', fieldId: 'nick' }))).toEqual(['name', 'company']);
    expect(ids(getRecallSourceFields(schema, { kind: 'field', fieldId: 'name' }))).toEqual(['company']);
  });

  it('offers only earlier pages to a page title and only hidden fields to the intro', () => {
    expect(ids(getRecallSourceFields(schema, { kind: 'page', pageId: 'p2' }))).toEqual(['name', 'nick', 'company']);
    expect(ids(getRecallSourceFields(schema, { kind: 'intro' }))).toEqual(['company']);
  });

  it('follows reading order inside a grid, column by column', () => {
    const grid = new GridField('g1', [50, 50]);
    const right = Object.assign(text('right'), { gridId: 'g1', gridColumn: 1 });
    const left = Object.assign(text('left'), { gridId: 'g1', gridColumn: 0 });
    const gridSchema = { pages: [page('p1', [grid, right, left, text('after')])] };
    expect(ids(getRecallSourceFields(gridSchema, { kind: 'field', fieldId: 'right' }))).toEqual(['left']);
    expect(ids(getRecallSourceFields(gridSchema, { kind: 'field', fieldId: 'after' }))).toEqual(['left', 'right']);
  });

  it('skips deleted fields', () => {
    const gone = Object.assign(text('gone'), { deleted: true });
    expect(ids(getRecallSourceFields({ pages: [page('p1', [gone, text('q')])] }, { kind: 'field', fieldId: 'q' }))).toEqual([]);
  });
});

describe('findRecallIssues', () => {
  const gone = Object.assign(text('gone'), { deleted: true });
  const schema = { pages: [page('p1', [text('name'), upload('cv'), gone, text('q'), text('later')])] };
  const at = { kind: 'field', fieldId: 'q' } as const;

  it('reports nothing for valid references', () => {
    expect(findRecallIssues('Hi {{name}}', schema, at)).toEqual([]);
    expect(findRecallIssues('No tokens', schema, at)).toEqual([]);
  });

  it('flags forward, self, deleted, unknown and unsupported references', () => {
    expect(findRecallIssues('{{later}} {{q}} {{gone}} {{nope}} {{cv}}', schema, at)).toEqual([
      { kind: 'forwardReference', fieldId: 'later' },
      { kind: 'selfReference', fieldId: 'q' },
      { kind: 'deletedField', fieldId: 'gone' },
      { kind: 'unknownField', fieldId: 'nope' },
      { kind: 'unsupportedField', fieldId: 'cv' },
    ]);
  });
});

describe('resolveLabelForDisplay', () => {
  const gone = Object.assign(text('gone', 'Old name'), { deleted: true });
  const schema = { pages: [page('p1', [text('name', 'Full name'), gone, text('q', 'Thanks {{name}}!')])] };

  it('shows each reference as the quoted field label in brackets', () => {
    expect(resolveLabelForDisplay('Thanks {{name}}! Which session?', schema)).toBe('Thanks [Full name]! Which session?');
    expect(resolveLabelForDisplay('Was {{gone}} right?', schema)).toBe('Was [Old name] right?');
  });

  it('leaves text without tokens, and unknown ids, exactly as they are', () => {
    expect(resolveLabelForDisplay('Plain label', schema)).toBe('Plain label');
    expect(resolveLabelForDisplay('Hi {{nope}}', schema)).toBe('Hi {{nope}}');
  });

  it('does not recurse into a quoted label that itself quotes', () => {
    expect(resolveLabelForDisplay('Re: {{q}}', schema)).toBe('Re: [Thanks …!]');
  });

  it('accepts a plain id → label map', () => {
    expect(resolveLabelForDisplay('Hi {{a}}', { a: 'Name' })).toBe('Hi [Name]');
  });

  it('uses the caller-provided fallback for blank referenced labels', () => {
    expect(resolveLabelForDisplay('Hi {{blank}}', { blank: '' }, 'பெயரிடப்படாத கேள்வி')).toBe(
      'Hi [பெயரிடப்படாத கேள்வி]'
    );
  });
});
