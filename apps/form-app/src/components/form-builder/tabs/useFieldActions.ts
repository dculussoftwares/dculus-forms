import { toast } from '@dculus/ui';
import { type FillableFormField, type FormField, isLayoutField } from '@dculus/types';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { useFormPermissions } from '../../../hooks/useFormPermissions';
import { useTranslation } from '../../../hooks/useTranslation';
import type { GridTarget } from '../../../store/types/store.types';

/**
 * The actions of one canvas field (select, delete with undo, duplicate, move, required), shared by
 * the classic field cards and the card canvas so both behave the same and obey the same permissions.
 */
export function useFieldActions({
  field,
  index,
  pageId,
  totalFields,
  columnMoves,
}: {
  field: FormField;
  index: number;
  pageId: string;
  totalFields: number;
  /** Grid children: one-step moves inside their column (absent = no neighbour that way). */
  columnMoves?: { up?: GridTarget; down?: GridTarget };
}) {
  const permissions = useFormPermissions();
  const canEdit = permissions.canEditFields();
  const canReorder = permissions.canReorderFields();
  const {
    selectedFieldId,
    setSelectedField,
    removeField,
    restoreField,
    duplicateField,
    reorderFields,
    moveFieldBetweenPages,
    copyFieldToPage,
    updateField,
    placeField,
    pages,
  } = useFormBuilderStore();
  const { t } = useTranslation('pageBuilderTab');

  const isSelected = selectedFieldId === field.id;
  const isFillable = !isLayoutField(field) && 'validation' in field;

  const select = () => setSelectedField(field.id);

  const remove = () => {
    const removed = removeField(pageId, field.id);
    if (removed !== false) {
      if (isSelected) {
        setSelectedField(null);
      }
      toast({
        title: t('notifications.fieldDeleted', { defaultValue: 'Question deleted' }),
        action: {
          label: t('notifications.undo', { defaultValue: 'Undo' }),
          onClick: () => {
            const restored = restoreField(pageId, field, index);
            if (restored) {
              setSelectedField(field.id);
            }
          },
        },
      });
    }
  };

  const placeInColumn = (target: GridTarget) => () => {
    placeField({ pageId, fieldId: field.id, target });
  };
  const isGridChild = columnMoves !== undefined;
  const moveUp = isGridChild
    ? columnMoves.up && placeInColumn(columnMoves.up)
    : index > 0
      ? () => reorderFields(pageId, index, index - 1)
      : undefined;
  const moveDown = isGridChild
    ? columnMoves.down && placeInColumn(columnMoves.down)
    : index < totalFields - 1
      ? () => reorderFields(pageId, index, index + 1)
      : undefined;

  const toggleRequired = (required: boolean) => {
    if (!canEdit || !isFillable) return;
    const currentValidation = (field as FillableFormField).validation || {};
    updateField(pageId, field.id, { validation: { ...currentValidation, required } });
  };

  return {
    pages,
    isSelected,
    isFillable,
    canEdit,
    canReorder,
    select,
    remove: canEdit ? remove : undefined,
    duplicate: canEdit ? () => duplicateField(pageId, field.id) : undefined,
    moveUp: canReorder ? moveUp : undefined,
    moveDown: canReorder ? moveDown : undefined,
    moveToPage: canEdit ? (target: string) => moveFieldBetweenPages(pageId, target, field.id) : undefined,
    copyToPage: canEdit ? (target: string) => copyFieldToPage(pageId, target, field.id) : undefined,
    toggleRequired: canEdit && isFillable ? toggleRequired : undefined,
    updateLabel: (label: string) => updateField(pageId, field.id, { label }),
    updateContent: (content: string) => {
      if (canEdit) updateField(pageId, field.id, { content });
    },
  };
}
