import { render, screen, fireEvent } from '@testing-library/react';
import QuizSettings from '../QuizSettings';
import mockEnQuiz from '../../../locales/en/quizSettings.json';

jest.unmock('@dculus/types');

jest.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      let node: unknown = mockEnQuiz;
      for (const segment of key.split('.')) {
        node = node && typeof node === 'object' ? (node as Record<string, unknown>)[segment] : undefined;
      }
      return typeof node === 'string' ? node : key;
    },
  }),
}));

jest.mock('../../../graphql/queries', () => ({ GET_QUIZ_STATS: {} }));
jest.mock('../../../graphql/mutations', () => ({ REGRADE_RESPONSES: {} }));
jest.mock('@apollo/client/react', () => ({
  useQuery: () => ({
    data: { quizStats: { responseCount: 3, gradedCount: 3, averagePercentage: 72.5, passRate: 66.67 } },
    refetch: jest.fn(),
  }),
  useMutation: () => [jest.fn(), { loading: false }],
}));

jest.mock('@dculus/ui', () => {
  const React = jest.requireActual('react');
  const passthrough =
    (tag: string) =>
    ({ children, ...props }: any) =>
      React.createElement(tag, props, children);
  return {
    Button: passthrough('button'),
    Input: (props: any) => React.createElement('input', props),
    Label: passthrough('label'),
    Textarea: (props: any) => React.createElement('textarea', props),
    RadioGroup: passthrough('div'),
    RadioGroupItem: () => null,
    Switch: ({ checked, onCheckedChange, ...props }: any) =>
      React.createElement('input', {
        type: 'checkbox',
        checked,
        onChange: (e: any) => onCheckedChange?.(e.target.checked),
        ...props,
      }),
    AlertDialog: ({ open, children }: any) => (open ? React.createElement('div', { role: 'alertdialog' }, children) : null),
    AlertDialogContent: passthrough('div'),
    AlertDialogHeader: passthrough('div'),
    AlertDialogFooter: passthrough('div'),
    AlertDialogTitle: passthrough('h2'),
    AlertDialogDescription: passthrough('p'),
    AlertDialogCancel: passthrough('button'),
    AlertDialogAction: passthrough('button'),
    toastError: jest.fn(),
    toastSuccess: jest.fn(),
  };
});

const quiz = {
  enabled: true,
  passThresholdPercent: 60,
  gradeRelease: 'immediate' as const,
  respondentVisibility: {
    totalScore: true,
    perQuestionCorrectness: true,
    correctAnswers: false,
    pointValues: false,
    feedback: false,
    passFailBadge: true,
  },
};

const renderPanel = (props: Partial<React.ComponentProps<typeof QuizSettings>> = {}) => {
  const onUpdate = jest.fn();
  const onSave = jest.fn();
  render(
    <QuizSettings
      settings={quiz}
      isSaving={false}
      onUpdate={onUpdate}
      onSave={onSave}
      requiresIdentity
      formId="form-1"
      isDirty
      {...props}
    />
  );
  return { onUpdate, onSave };
};

describe('QuizSettings', () => {
  it('flags a pass threshold over 100, does not update settings and disables save', () => {
    const { onUpdate } = renderPanel();
    fireEvent.change(screen.getByTestId('quiz-pass-threshold-input'), { target: { value: '150' } });

    expect(screen.getByTestId('quiz-pass-threshold-error')).toBeTruthy();
    expect(onUpdate).not.toHaveBeenCalled();
    expect((screen.getByTestId('save-quiz-settings-button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('accepts a threshold within 0 to 100', () => {
    const { onUpdate } = renderPanel();
    fireEvent.change(screen.getByTestId('quiz-pass-threshold-input'), { target: { value: '75' } });

    expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ passThresholdPercent: 75 }));
    expect(screen.queryByTestId('quiz-pass-threshold-error')).toBeNull();
  });

  it('disables save when nothing changed', () => {
    renderPanel({ isDirty: false });
    expect((screen.getByTestId('save-quiz-settings-button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows the regrade warning, stats and button when responses exist', () => {
    renderPanel({ isDirty: false });
    expect(screen.getByTestId('quiz-regrade-warning')).toBeTruthy();
    expect(screen.getByTestId('quiz-stats').textContent).toContain('72.5%');
    expect((screen.getByTestId('quiz-regrade-button') as HTMLButtonElement).disabled).toBe(false);
  });

  it('asks to save before regrading when there are unsaved edits', () => {
    renderPanel({ isDirty: true });
    expect((screen.getByTestId('quiz-regrade-button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('confirms turning quiz mode off in the app dialog, not a native confirm', () => {
    const nativeConfirm = jest.spyOn(window, 'confirm');
    const { onUpdate } = renderPanel();
    fireEvent.click(screen.getByTestId('quiz-enabled-checkbox'));

    expect(nativeConfirm).not.toHaveBeenCalled();
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('confirm-disable-quiz-button'));
    expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
    nativeConfirm.mockRestore();
  });
});
