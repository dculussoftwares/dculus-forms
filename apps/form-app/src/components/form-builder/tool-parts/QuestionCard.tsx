import React, { useState } from 'react';
import { HelpCircle } from 'lucide-react';
import { Button } from '@dculus/ui';
import { cn } from '@dculus/utils';
import { useTranslation } from '../../../hooks/useTranslation';
import type { AskUserQuestion } from '../../../lib/aiAgentTypes';

interface Props {
  questions: AskUserQuestion[];
  /** Only the last message can still be answered. */
  active: boolean;
  /** Sends the answer as the user's next message. */
  onAnswer: (answer: string) => void;
}

/** The AI's question before it builds. One click answers it; typing a reply works too. */
const QuestionCard: React.FC<Props> = ({ questions, active, onAnswer }) => {
  const { t } = useTranslation('aiEditDrawer');
  const [picked, setPicked] = useState<Record<number, string>>({});
  const single = questions.length === 1;
  const complete = questions.every((_, index) => picked[index]);

  const pick = (index: number, option: string) => {
    if (single) onAnswer(option);
    else setPicked((current) => ({ ...current, [index]: option }));
  };

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-3 text-sm shadow-sm" data-testid="ai-question-card">
      {questions.map(({ question, options }, index) => (
        <fieldset key={question} className="space-y-2">
          <legend className="flex items-start gap-2 font-medium text-foreground">
            <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>{question}</span>
          </legend>
          <div className="flex flex-wrap gap-1.5">
            {options.map((option) => (
              <button
                key={option}
                type="button"
                disabled={!active}
                aria-pressed={single ? undefined : picked[index] === option}
                onClick={() => pick(index, option)}
                className={cn(
                  'rounded-lg border px-3 py-1.5 text-left text-xs transition-colors',
                  picked[index] === option ? 'border-primary bg-primary/10 text-foreground' : 'border-border bg-background hover:border-primary hover:bg-accent',
                  'disabled:pointer-events-none disabled:opacity-60'
                )}
              >
                {option}
              </button>
            ))}
          </div>
        </fieldset>
      ))}
      {active && (
        <div className="flex items-center justify-between gap-2">
          <Button size="sm" variant="ghost" className="-ml-2" onClick={() => onAnswer(t('question.youDecideMessage'))}>
            {t('question.youDecide')}
          </Button>
          {!single && (
            <Button
              size="sm"
              disabled={!complete}
              onClick={() => onAnswer(questions.map(({ question }, index) => `${question} ${picked[index]}`).join('\n'))}
            >
              {t('question.send')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};

export default QuestionCard;
