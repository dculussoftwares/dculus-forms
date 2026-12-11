import React, { useRef } from 'react';
import { Check, Plus, X, AlertTriangle } from 'lucide-react';
import { FieldType, type FieldGrading, type FormField } from '@dculus/types';
import { cn } from '@dculus/utils';
import { useTranslation } from '../../../hooks/useTranslation';
import { flushPendingFieldEdits } from '../../../hooks/useFieldEditor';
import { createDefaultGrading, markCorrectOption } from '../../../utils/gradingSelection';
import { saveInlineFieldEdit, useInlineDraft } from './inlineEdit';
import { useFieldErrorText } from './InlineText';

const nonBlank = (options: string[]) => options.filter((option) => option.trim() !== '');

/**
 * The choices of a single choice, checkboxes or dropdown question, edited on the rows the
 * respondent picks from. In quiz mode the correct answer is marked on the row itself.
 */
export const InlineChoices: React.FC<{
  pageId: string;
  field: FormField;
  readOnly: boolean;
  quiz: boolean;
}> = ({ pageId, field, readOnly, quiz }) => {
  const { t } = useTranslation('pageBuilderTab');
  const { t: tQuiz } = useTranslation('quizGrading');
  const errorText = useFieldErrorText();
  const ref = useRef<HTMLDivElement>(null);
  const { options = [], grading } = field as unknown as { options?: string[]; grading?: FieldGrading };
  const { draft, error, change } = useInlineDraft(
    options,
    (next) => saveInlineFieldEdit(pageId, field.id, { options: next }),
    ref
  );

  const isMultiple = field.type === FieldType.CHECKBOX_FIELD;
  // Same floor as the settings schema: a single choice needs two options, the others one
  const minimum = field.type === FieldType.RADIO_FIELD ? 2 : 1;
  const accepted = grading?.acceptedAnswers ?? [];
  const stale = quiz ? accepted.filter((answer) => !nonBlank(options).includes(answer)) : [];

  const update = (next: string[]) => {
    if (!readOnly) change(next, nonBlank(next));
  };
  const saveGrading = (changes: Partial<FieldGrading>) => {
    flushPendingFieldEdits();
    saveInlineFieldEdit(pageId, field.id, {
      grading: { ...(grading ?? createDefaultGrading(field.type)), ...changes },
    });
  };
  const addRow = () => {
    update([...draft, '']);
    setTimeout(() => {
      const inputs = ref.current?.querySelectorAll<HTMLInputElement>('input');
      inputs?.[inputs.length - 1]?.focus();
    }, 0);
  };

  return (
    <div ref={ref} onFocus={flushPendingFieldEdits} data-testid="canvas-choices">
      <ul className="space-y-2">
        {draft.map((option, index) => {
          const correct = quiz && option.trim() !== '' && accepted.includes(option);
          const markLabel = tQuiz(isMultiple ? 'selection.markCorrectMultiple' : 'selection.markCorrectSingle');
          return (
            <li
              key={index}
              data-testid="canvas-choice-row"
              className={cn(
                'flex min-h-[52px] items-center gap-3 rounded-lg border px-3 py-2 focus-within:ring-2 focus-within:ring-gray-900 dark:focus-within:ring-white',
                correct
                  ? 'border-green-600 bg-green-500/10'
                  : 'border-gray-300 bg-white/60 dark:border-white/30 dark:bg-white/10'
              )}
            >
              <span
                aria-hidden="true"
                className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded border border-gray-300 bg-white text-xs font-semibold text-gray-500 dark:border-white/40 dark:bg-transparent dark:text-gray-200"
              >
                {index < 26 ? String.fromCharCode(65 + index) : index + 1}
              </span>
              <input
                value={option}
                readOnly={readOnly}
                onChange={(event) => update(draft.map((o, i) => (i === index ? event.target.value : o)))}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  if (!readOnly && index === draft.length - 1 && option.trim()) addRow();
                }}
                placeholder={t('cardCanvas.choicePlaceholder', { values: { number: index + 1 } })}
                aria-label={t('cardCanvas.choiceLabel', { values: { number: index + 1 } })}
                data-testid={`canvas-choice-input-${index}`}
                className="min-w-0 flex-1 bg-transparent text-base text-gray-900 outline-none placeholder:text-gray-400 dark:text-white"
              />
              {quiz && (
                <button
                  type="button"
                  aria-pressed={correct}
                  aria-label={markLabel}
                  title={markLabel}
                  disabled={readOnly || option.trim() === ''}
                  data-testid={`canvas-choice-correct-${index}`}
                  onClick={() => saveGrading(markCorrectOption(field.type, grading, option, !correct))}
                  className={cn(
                    'inline-flex h-7 w-7 flex-shrink-0 items-center justify-center border disabled:opacity-40',
                    isMultiple ? 'rounded' : 'rounded-full',
                    correct
                      ? 'border-green-600 bg-green-600 text-white'
                      : 'border-gray-300 text-gray-400 hover:border-green-600 hover:text-green-600 dark:border-white/40'
                  )}
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
              {!readOnly && (
                <button
                  type="button"
                  aria-label={t('cardCanvas.removeChoice', { values: { number: index + 1 } })}
                  title={t('cardCanvas.removeChoice', { values: { number: index + 1 } })}
                  disabled={draft.length <= minimum}
                  data-testid={`canvas-choice-remove-${index}`}
                  onClick={() => update(draft.filter((_, i) => i !== index))}
                  className="flex-shrink-0 rounded p-1 text-gray-400 hover:text-red-600 disabled:opacity-30 disabled:hover:text-gray-400"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {!readOnly && (
        <button
          type="button"
          onClick={addRow}
          data-testid="canvas-choice-add"
          className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-gray-400 px-3 py-2 text-sm font-medium text-gray-600 hover:bg-gray-500/10 dark:border-white/40 dark:text-gray-200"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          {t('cardCanvas.addChoice')}
        </button>
      )}
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-red-700 dark:text-red-300">
          {errorText(error)}
        </p>
      )}
      {stale.map((answer) => (
        <p
          key={answer}
          data-testid="canvas-stale-answer"
          className="mt-1.5 flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300"
        >
          <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
          <span>{tQuiz('selection.staleAnswerWarning', { values: { option: answer } })}</span>
          {!readOnly && (
            <button
              type="button"
              className="font-medium underline"
              onClick={() => saveGrading({ acceptedAnswers: accepted.filter((a) => a !== answer) })}
            >
              {tQuiz('selection.removeStaleAnswer')}
            </button>
          )}
        </p>
      ))}
    </div>
  );
};
