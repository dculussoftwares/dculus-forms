import { renderHook, act } from '@testing-library/react';
import { z } from 'zod';
import { FieldType, FormField, getFieldValidationSchema } from '@dculus/types';
import { useFieldEditor, FIELD_AUTOSAVE_DELAY_MS } from '../../../../hooks/useFieldEditor';
import { markCorrectOption } from '../../../../utils/gradingSelection';
import { saveInlineFieldEdit, shiftCaret, useInlineDraft } from '../inlineEdit';

const mockUpdateField = jest.fn();
let mockField: Record<string, any>;

jest.mock('../../../../store/useFormBuilderStore', () => ({
  useFormBuilderStore: {
    getState: () => ({
      pages: [{ id: 'p1', fields: [mockField] }],
      updateField: mockUpdateField,
    }),
  },
}));

// The panel's resolver is not under test; saves are validated by the schema below
jest.mock('@hookform/resolvers/zod', () => ({
  zodResolver: () => async (values: unknown) => ({ values, errors: {} }),
}));

const schema = z
  .object({
    label: z.string().min(1, 'labelRequired'),
    options: z
      .array(z.string())
      .min(2, 'minOptions')
      .refine((options) => new Set(options).size === options.length, 'duplicateOptions'),
  })
  .passthrough();

const radio = () => ({
  id: 'f1',
  type: FieldType.RADIO_FIELD,
  label: 'Colour?',
  hint: '',
  prefix: '',
  defaultValue: 'Red',
  options: ['Red', 'Green'],
  grading: { mode: 'exact', pointValue: 1, acceptedAnswers: ['Red'] },
  validation: { required: false },
});

beforeEach(() => {
  jest.useFakeTimers();
  (getFieldValidationSchema as jest.Mock).mockReturnValue(schema);
  mockField = radio();
  mockUpdateField.mockReset();
  mockUpdateField.mockImplementation((_page: string, _field: string, updates: object) => {
    mockField = { ...mockField, ...updates };
  });
});
afterEach(() => jest.useRealTimers());

describe('saveInlineFieldEdit', () => {
  it('writes only the changed property', () => {
    expect(saveInlineFieldEdit('p1', 'f1', { label: 'Favourite?' })).toBeNull();
    expect(mockUpdateField).toHaveBeenCalledWith('p1', 'f1', { label: 'Favourite?' });
  });

  it('renames an option the way the settings panel does, leaving answer key and default alone', () => {
    saveInlineFieldEdit('p1', 'f1', { options: ['Crimson', 'Green'] });

    // The same payload the panel writes: no grading, default value or conditions
    expect(mockUpdateField).toHaveBeenCalledTimes(1);
    expect(mockUpdateField).toHaveBeenCalledWith('p1', 'f1', { options: ['Crimson', 'Green'] });
    expect(mockField.grading.acceptedAnswers).toEqual(['Red']);
    expect(mockField.defaultValue).toBe('Red');
  });

  it('reports an invalid edit without writing it', () => {
    expect(saveInlineFieldEdit('p1', 'f1', { options: ['Red', 'Red'] })).toBe('duplicateOptions');
    expect(mockUpdateField).not.toHaveBeenCalled();
  });

  it('is not blocked by a problem elsewhere on the field', () => {
    mockField.options = ['Only one'];
    expect(saveInlineFieldEdit('p1', 'f1', { label: 'New' })).toBeNull();
    expect(mockUpdateField).toHaveBeenCalledWith('p1', 'f1', { label: 'New' });
  });

  it('writes the pending panel input first, so neither editor overwrites the other', () => {
    const panel = renderHook(
      (props: { field: FormField }) =>
        useFieldEditor({
          field: props.field,
          onSave: (updates, fieldId) => mockUpdateField('p1', fieldId, updates),
        }),
      { initialProps: { field: mockField as unknown as FormField } }
    );
    act(() => {
      panel.result.current.form.setValue('label' as any, 'From the panel' as any);
    });
    expect(mockUpdateField).not.toHaveBeenCalled();

    act(() => {
      saveInlineFieldEdit('p1', 'f1', { hint: 'From the canvas' });
    });
    expect(mockUpdateField.mock.calls.map((call) => call[2])).toEqual([
      { label: 'From the panel' },
      { hint: 'From the canvas' },
    ]);

    panel.rerender({ field: { ...mockField } as unknown as FormField });
    act(() => {
      jest.advanceTimersByTime(FIELD_AUTOSAVE_DELAY_MS * 2);
    });
    expect(mockUpdateField).toHaveBeenCalledTimes(2);
    expect(mockField).toMatchObject({ label: 'From the panel', hint: 'From the canvas' });
  });
});

describe('useInlineDraft', () => {
  it('follows changes made elsewhere and keeps an unsaved draft', () => {
    const save = jest.fn((value: string) => (value ? null : 'labelRequired'));
    const { result, rerender } = renderHook(({ value }) => useInlineDraft(value, save), {
      initialProps: { value: 'A' },
    });

    act(() => result.current.change(''));
    rerender({ value: 'A' });
    expect(result.current.draft).toBe('');
    expect(result.current.error).toBe('labelRequired');

    rerender({ value: 'From a collaborator' });
    expect(result.current.draft).toBe('From a collaborator');
    expect(result.current.error).toBeNull();
  });
});

describe('shiftCaret', () => {
  it('keeps the caret at the same text when something changes around it', () => {
    expect(shiftCaret('Which colour', 'Hey. Which colour', 5)).toBe(10);
    expect(shiftCaret('Which colour', 'Which colour?', 5)).toBe(5);
    expect(shiftCaret('Which colour', 'colour', 3)).toBeLessThanOrEqual('colour'.length);
  });
});

describe('markCorrectOption', () => {
  it('replaces the answer of a single choice and collects those of checkboxes', () => {
    expect(markCorrectOption(FieldType.RADIO_FIELD, radio().grading as any, 'Green', true)).toEqual({
      mode: 'exact',
      acceptedAnswers: ['Green'],
    });
    expect(
      markCorrectOption(FieldType.CHECKBOX_FIELD, radio().grading as any, 'Green', true)
    ).toMatchObject({ mode: 'set', acceptedAnswers: ['Red', 'Green'] });
  });

  it('clears a single-choice key when the correct option is unmarked, and never touches other options', () => {
    expect(markCorrectOption(FieldType.RADIO_FIELD, radio().grading as any, 'Red', false)).toEqual({
      mode: 'exact',
      acceptedAnswers: [],
    });
    expect(markCorrectOption(FieldType.IMAGE_CHOICE_FIELD, radio().grading as any, 'Red', false)).toMatchObject({
      mode: 'set',
      acceptedAnswers: [],
    });
  });
});
