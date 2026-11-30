import { renderHook } from '@testing-library/react';
import { FieldType, FormPage } from '@dculus/types';
import { useAnswerRecall } from '../useAnswerRecall';

jest.unmock('@dculus/types');

jest.mock('../useTranslation', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

// The real store reads import.meta; these tests pass pages directly
jest.mock('../../store/useFormBuilderStore', () => ({
  useFormBuilderStore: (selector: (state: { pages: unknown[] }) => unknown) => selector({ pages: [] }),
}));

const page = (id: string, fields: Array<Record<string, unknown>>): FormPage =>
  ({ id, title: id, order: 0, fields } as unknown as FormPage);

const pages = [
  page('p1', [
    { id: 'name', type: FieldType.TEXT_INPUT_FIELD, label: 'Full name' },
    { id: 'cv', type: FieldType.FILE_UPLOAD_FIELD, label: 'CV' },
    { id: 'gone', type: FieldType.TEXT_INPUT_FIELD, label: 'Old', deleted: true },
  ]),
  page('p2', [
    { id: 'q', type: FieldType.TEXT_INPUT_FIELD, label: 'Thanks {{name}}!' },
    { id: 'later', type: FieldType.TEXT_INPUT_FIELD, label: 'Later' },
    { id: 'company', type: FieldType.HIDDEN_FIELD, label: 'Company' },
  ]),
];

describe('useAnswerRecall', () => {
  it('offers only earlier quotable fields, plus hidden fields', () => {
    const { result } = renderHook(() => useAnswerRecall({ kind: 'field', fieldId: 'q' }, pages));
    expect(result.current.options).toEqual([
      { fieldId: 'name', label: 'Full name' },
      { fieldId: 'company', label: 'Company' },
    ]);
  });

  it('labels pills with the current label and flags problem quotes', () => {
    const { result } = renderHook(() => useAnswerRecall({ kind: 'field', fieldId: 'q' }, pages));
    expect(result.current.describe('name')).toEqual({ label: 'Full name', broken: false });
    expect(result.current.describe('later')).toEqual({ label: 'Later', broken: true });
    expect(result.current.describe('gone')).toEqual({ label: 'Old', broken: true });
    expect(result.current.describe('missing').broken).toBe(true);
    expect(result.current.issuesOf('{{later}} {{q}}').map((issue) => issue.kind)).toEqual([
      'forwardReference',
      'selfReference',
    ]);
  });

  it('reads tokenized text with quoted labels', () => {
    const { result } = renderHook(() => useAnswerRecall({ kind: 'field', fieldId: 'later' }, pages));
    expect(result.current.readable('Re: {{q}}')).toBe('Re: [Thanks …!]');
  });
});
