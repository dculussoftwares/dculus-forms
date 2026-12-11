import { render, screen, fireEvent } from '@testing-library/react';
import { FieldType, FormField } from '@dculus/types';
import { InlineChoices } from '../InlineChoices';

const mockSave = jest.fn((..._args: unknown[]) => null);

jest.mock('../inlineEdit', () => ({
  ...jest.requireActual('../inlineEdit'),
  saveInlineFieldEdit: (...args: unknown[]) => mockSave(...args),
}));
jest.mock('../../../../store/useFormBuilderStore', () => ({ useFormBuilderStore: { getState: jest.fn() } }));
jest.mock('../../../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const field = {
  id: 'f1',
  type: FieldType.RADIO_FIELD,
  options: ['Red', 'Green', 'Blue'],
  grading: { mode: 'exact', pointValue: 2, acceptedAnswers: ['Red'] },
} as unknown as FormField;

const input = (index: number) => screen.getByTestId(`canvas-choice-input-${index}`) as HTMLInputElement;

beforeEach(() => mockSave.mockClear());

describe('InlineChoices', () => {
  it('edits, adds and removes choices through the shared save', () => {
    render(<InlineChoices pageId="p1" field={field} readOnly={false} quiz={false} />);

    fireEvent.change(input(0), { target: { value: 'Crimson' } });
    expect(mockSave).toHaveBeenLastCalledWith('p1', 'f1', { options: ['Crimson', 'Green', 'Blue'] });

    fireEvent.click(screen.getByTestId('canvas-choice-remove-1'));
    expect(mockSave).toHaveBeenLastCalledWith('p1', 'f1', { options: ['Crimson', 'Blue'] });

    // A single choice keeps at least two
    expect(screen.getByTestId('canvas-choice-remove-0')).toBeDisabled();
    fireEvent.click(screen.getByTestId('canvas-choice-add'));
    expect(screen.getAllByTestId('canvas-choice-row')).toHaveLength(3);
  });

  it('marks the correct answer on the row, keeping the points', () => {
    render(<InlineChoices pageId="p1" field={field} readOnly={false} quiz />);

    expect(screen.getByTestId('canvas-choice-correct-0')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByTestId('canvas-choice-correct-1'));
    expect(mockSave).toHaveBeenLastCalledWith('p1', 'f1', {
      grading: { mode: 'exact', pointValue: 2, acceptedAnswers: ['Green'] },
    });
  });

  it('clears the answer key when the correct row is clicked again', () => {
    render(<InlineChoices pageId="p1" field={field} readOnly={false} quiz />);

    fireEvent.click(screen.getByTestId('canvas-choice-correct-0'));
    expect(mockSave).toHaveBeenLastCalledWith('p1', 'f1', {
      grading: { mode: 'exact', pointValue: 2, acceptedAnswers: [] },
    });
  });

  it('warns about an answer key that no longer matches after a rename, without rewriting it', () => {
    render(<InlineChoices pageId="p1" field={{ ...field, options: ['Crimson', 'Green'] } as FormField} readOnly={false} quiz />);

    expect(screen.getByTestId('canvas-stale-answer')).toBeInTheDocument();
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('cannot be edited without permission or connection', () => {
    render(<InlineChoices pageId="p1" field={field} readOnly quiz />);

    expect(input(0)).toHaveAttribute('readonly');
    expect(screen.getByTestId('canvas-choice-correct-1')).toBeDisabled();
    expect(screen.queryByTestId('canvas-choice-add')).toBeNull();
    expect(screen.queryByTestId('canvas-choice-remove-0')).toBeNull();
  });
});
