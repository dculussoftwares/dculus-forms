import { useMemo } from 'react';
import { FieldType, isLayoutField } from '@dculus/types';
import { useFormBuilderStore } from '../store/useFormBuilderStore';
import { useTranslation } from './useTranslation';

export interface AIChip {
  key: string;
  label: string;
  /** What is sent (or put in the box to finish); shown as the user's own message, so it is translated. */
  prompt: string;
}

const CHIPS_SHOWN = 4;

/**
 * Suggestions for the chat, picked from the state of the form: whole forms to start from while it
 * is empty, then the parts a finished form usually still lacks. Prompts state a goal and never
 * name an agent tool; the model picks its tools. `done` holds the keys the chat already took care of.
 */
export function useAIChips(done: string = ''): AIChip[] {
  const pages = useFormBuilderStore((state) => state.pages);
  const layout = useFormBuilderStore((state) => state.layout);
  const conditions = useFormBuilderStore((state) => state.conditions);
  const { t } = useTranslation('aiEditDrawer');

  return useMemo(() => {
    const fields = pages.flatMap((page) => page.fields ?? []).filter((field) => !isLayoutField(field) && field.type !== FieldType.RICH_TEXT_FIELD);
    const hasEmail = fields.some((field) => field.type === FieldType.EMAIL_FIELD);
    const keys =
      fields.length === 0
        ? ['contactForm', 'eventForm', 'feedbackForm', 'quizForm']
        : [
            ...(hasEmail ? ['thankYouEmail'] : []),
            'notifyMe',
            ...(!layout?.thankYouContent ? ['thankYouPage'] : []),
            ...(fields.length > 2 && !conditions?.length ? ['addLogic'] : []),
            'reviewForm',
            ...(pages.length > 1 ? ['reorganisePages'] : []),
          ];
    const finished = done.split(' ');
    return keys.filter((key) => !finished.includes(key)).slice(0, CHIPS_SHOWN).map((key) => ({ key, label: t(`chips.${key}.label`), prompt: t(`chips.${key}.prompt`) }));
  }, [pages, layout?.thankYouContent, conditions, done, t]);
}
