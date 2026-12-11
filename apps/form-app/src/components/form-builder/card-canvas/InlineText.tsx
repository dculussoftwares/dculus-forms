import React, { useRef } from 'react';
import { cn } from '@dculus/utils';
import { RecallInput } from '../recall/RecallInput';
import { useTranslation } from '../../../hooks/useTranslation';
import { flushPendingFieldEdits } from '../../../hooks/useFieldEditor';
import { saveInlineFieldEdit, useInlineDraft } from './inlineEdit';

/** Turns a schema message key (`namespace:errorMessages.x`) into text. */
export function useFieldErrorText() {
  const { t } = useTranslation('fieldSettingsConstants');
  return (message: string) => t(message.replace(/^fieldSettingsConstants:/, ''));
}

/** Styles the settings panel's question input as bare text on the card. */
const BARE_INPUT_CLASS = cn(
  'rounded-none border-0 border-b-2 border-transparent bg-transparent text-gray-900 dark:border-transparent dark:bg-transparent dark:text-white',
  'hover:border-gray-300 focus-within:border-gray-900 dark:hover:border-white/30 dark:focus-within:border-white',
  '[&_[contenteditable]]:min-h-0 [&_[contenteditable]]:px-0 [&_[contenteditable]+div]:left-0 [&_.pointer-events-none]:left-0',
  '[&_[data-testid=recall-insert-answer]]:opacity-0 [&:focus-within_[data-testid=recall-insert-answer]]:opacity-100'
);

/** Keeps the (hidden until focus) insert button out of the row, so the marker sits right after the text. */
const HUG_INPUT_CLASS =
  '[&_[data-testid=recall-insert-answer]]:absolute [&_[data-testid=recall-insert-answer]]:-top-7 [&_[data-testid=recall-insert-answer]]:right-0';

/** The question title or description, edited where the respondent reads it. */
export const InlineFieldText: React.FC<{
  pageId: string;
  fieldId: string;
  property: 'label' | 'hint';
  value: string;
  readOnly: boolean;
  placeholder: string;
  ariaLabel: string;
  className?: string;
  /** Shrink the editor to its text, so a marker can follow it directly. */
  hug?: boolean;
}> = ({ pageId, fieldId, property, value, readOnly, placeholder, ariaLabel, className, hug }) => {
  const ref = useRef<HTMLDivElement>(null);
  const errorText = useFieldErrorText();
  const { draft, error, change } = useInlineDraft(
    value,
    (next) => saveInlineFieldEdit(pageId, fieldId, { [property]: next }),
    ref
  );

  return (
    <div ref={ref} onFocus={flushPendingFieldEdits} className={cn(hug && 'w-fit min-w-[10ch] max-w-full')}>
      <RecallInput
        location={{ kind: 'field', fieldId }}
        value={draft}
        onChange={(next) => {
          if (!readOnly) change(next);
        }}
        onEnter={() => (document.activeElement as HTMLElement | null)?.blur()}
        multiline
        compactInsert
        disabled={readOnly}
        placeholder={placeholder}
        ariaLabel={ariaLabel}
        className={cn(BARE_INPUT_CLASS, readOnly && 'opacity-100', hug && HUG_INPUT_CLASS, className)}
        data-testid={`field-${property === 'label' ? 'label' : 'hint'}-editor-${fieldId}`}
      />
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-700 dark:text-red-300">
          {errorText(error)}
        </p>
      )}
    </div>
  );
};
