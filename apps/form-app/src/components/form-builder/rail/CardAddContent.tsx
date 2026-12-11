import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@dculus/ui';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { useFormPermissions } from '../../../hooks/useFormPermissions';
import { useTranslation } from '../../../hooks/useTranslation';
import { buildBuilderCards, findBuilderCardIndex } from '../../../utils/builderCards';
import { isTypingTarget } from '../../../utils/isTypingTarget';
import { FieldPickerPopover } from '../field-library/FieldPickerPopover';

/**
 * Card mode's "Add content": opens the dialog with every field type and inserts after the card on
 * screen. "/" opens it too, as it does in the classic field library.
 */
export const CardAddContent: React.FC = () => {
  const { t } = useTranslation('fieldLibrary');
  const canAdd = useFormPermissions().canAddFields();
  const pages = useFormBuilderStore((state) => state.pages);
  const selectedFieldId = useFormBuilderStore((state) => state.selectedFieldId);
  const selectedPageId = useFormBuilderStore((state) => state.selectedPageId);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!canAdd) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || isTypingTarget(event.target)) return;
      event.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canAdd]);

  const cards = buildBuilderCards(pages);
  const card = cards[findBuilderCardIndex(cards, selectedFieldId, selectedPageId)];
  if (!canAdd || !card) return null;

  return (
    <FieldPickerPopover
      pageId={card.pageId}
      insertIndex={card.end}
      idPrefix=""
      open={open}
      onOpenChange={setOpen}
    >
      <Button data-testid="rail-add-content-button" className="h-9 w-full justify-center gap-1.5 text-sm font-semibold">
        <Plus className="h-4 w-4" />
        {t('trigger')}
      </Button>
    </FieldPickerPopover>
  );
};
