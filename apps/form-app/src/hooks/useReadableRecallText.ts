import { useMemo } from 'react';
import { hasRecallTokens, resolveLabelForDisplay } from '@dculus/types';
import { useFormBuilderStore } from '../store/useFormBuilderStore';
import { useTranslation } from './useTranslation';

/**
 * A builder label or page title as the owner should read it: "Thanks [Full name]!"
 * instead of the raw `{{fieldId}}` token. Only text that holds a token subscribes to
 * the schema, so plain labels in long lists don't re-render on every edit.
 */
export const useReadableRecallText = (text: string | null | undefined): string => {
  const { t } = useTranslation('answerRecall');
  const tokenized = hasRecallTokens(text);
  const pages = useFormBuilderStore((state) => (tokenized ? state.pages : null));
  const source = useMemo(() => (pages ? { pages } : null), [pages]);
  return resolveLabelForDisplay(text, source, t('untitled'));
};
