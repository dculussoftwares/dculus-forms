import React from 'react';
import { AlertTriangle } from 'lucide-react';
import type { RecallLocation } from '@dculus/types';
import { RecallTextInput } from '@dculus/ui';
import { useAnswerRecall } from '../../../hooks/useAnswerRecall';
import { useTranslation } from '../../../hooks/useTranslation';

interface RecallInputProps {
  location: RecallLocation;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  placeholder?: string;
  id?: string;
  ariaLabel?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  compactInsert?: boolean;
  className?: string;
  onEnter?: () => void;
  onEscape?: () => void;
  onBlur?: () => void;
  'data-testid'?: string;
}

/**
 * Question text that can quote earlier answers: "@" or "Insert answer" opens the
 * picker, quotes show as pills, and problem quotes are explained underneath.
 */
export const RecallInput: React.FC<RecallInputProps> = ({ location, value, ...props }) => {
  const { t } = useTranslation('answerRecall');
  const recall = useAnswerRecall(location);
  const issues = recall.issuesOf(value);

  return (
    <div className="space-y-1">
      <RecallTextInput
        // A new editor per field or page, so nothing (undo history, caret) carries across
        key={location.kind === 'field' ? location.fieldId : location.kind === 'page' ? location.pageId : 'intro'}
        {...props}
        value={value}
        options={recall.options}
        describe={recall.describe}
        insertLabel={t('insert')}
        insertUnavailableHint={t(location.kind === 'page' ? 'unavailable.page' : 'unavailable.field')}
      />
      {issues.length > 0 && (
        <ul className="space-y-0.5" data-testid="recall-issues">
          {issues.map((issue) => (
            <li
              key={`${issue.kind}-${issue.fieldId}`}
              className="flex items-start gap-1 text-[11px] leading-snug text-amber-700 dark:text-amber-300"
            >
              <AlertTriangle className="mt-px h-3 w-3 flex-shrink-0" aria-hidden="true" />
              <span>{recall.describeIssue(issue)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
