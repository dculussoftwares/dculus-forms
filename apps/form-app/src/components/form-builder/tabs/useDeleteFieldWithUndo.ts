/**
 * One delete path for a single question: the card menu, the settings panel and the keyboard all
 * soft-delete through `removeField`, offer Undo, and move the selection to the neighbouring
 * question (the next one, else the previous one, else the page) so the settings panel never
 * collapses to an empty state. Grids use `useDeleteGridWithUndo`.
 */
import React from 'react';
import { toast } from '@dculus/ui';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { useTranslation } from '../../../hooks/useTranslation';

export const useDeleteFieldWithUndo = () => {
  const { t } = useTranslation('pageBuilderTab');

  return React.useCallback(
    (pageId: string, fieldId: string): boolean => {
      const state = useFormBuilderStore.getState();
      const page = state.pages.find((p) => p.id === pageId);
      const index = page ? page.fields.findIndex((f) => f.id === fieldId) : -1;
      if (!page || index === -1) return false;
      const field = page.fields[index];
      const neighbour = page.fields[index + 1] ?? page.fields[index - 1];

      if (state.removeField(pageId, fieldId) === false) return false;

      if (state.selectedFieldId === fieldId) {
        if (neighbour) state.setSelectedField(neighbour.id);
        else state.setSelectedPage(pageId);
      }

      toast({
        title: t('notifications.fieldDeleted', { defaultValue: 'Question deleted' }),
        action: {
          label: t('notifications.undo', { defaultValue: 'Undo' }),
          onClick: () => {
            const { restoreField, setSelectedField } = useFormBuilderStore.getState();
            if (restoreField(pageId, field, index)) setSelectedField(field.id);
          },
        },
      });
      return true;
    },
    [t]
  );
};
