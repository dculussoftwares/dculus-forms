import React, { useMemo } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { useNavigate, useParams } from 'react-router';
import { ChevronRight, Zap } from 'lucide-react';
import { FormField, FieldType, PageModeType, RichTextFormField, isLayoutField, resolvePageMode } from '@dculus/types';
import { cn, stripHtmlAndTruncate } from '@dculus/utils';
import { useFormPermissions } from '../../../hooks/useFormPermissions';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { useTranslation } from '../../../hooks/useTranslation';
import { useReadableRecallText } from '../../../hooks/useReadableRecallText';
import { getRulesForField } from '../../../utils/getRulesForField';
import { getFieldTypeConfig, getCategoryColor } from '../tabs/PageBuilderFieldCard';
import { useCardNumber } from '../tabs/CardNumberBadge';
import { isCardFormsEnabled } from '../../../lib/config';

interface RailFieldChipProps {
  field: FormField;
  index: number;
  pageId: string;
  /** Question number; omitted for a grid, which is a container rather than a question. */
  number?: number;
  isSelected: boolean;
  /** A grid chip's expand/collapse control for its child chips. */
  collapse?: { expanded: boolean; onToggle: () => void };
  /** Indents a grid child under its grid chip. */
  nested?: boolean;
}

/**
 * RailFieldChip - a single numbered field row inside a rail page group. Draggable
 * (existing-field, matching PageBuilderFieldCard's DraggableFieldCard convention)
 * so it plugs into PageBuilderTab.handleDragEnd's existing reorder/cross-page-move
 * logic without any changes there.
 */
export const RailFieldChip: React.FC<RailFieldChipProps> = ({
  field,
  index,
  pageId,
  number,
  isSelected,
  collapse,
  nested = false,
}) => {
  const { t } = useTranslation('journeyRail');
  const { t: tGrid } = useTranslation('gridLayout');
  // Card mode numbers what a respondent sees: a grid is one card, its questions and rich text are
  // unnumbered (same numbers as the canvas badges). Classic keeps the per-question number.
  const isCardLayout = useFormBuilderStore((state) => resolvePageMode(state.layout) === PageModeType.CARDS);
  // Same gate as the canvas: with the flag off the canvas is classic, so the rail is too
  const isCardMode = isCardFormsEnabled() && isCardLayout;
  const cardNumber = useCardNumber(field.id);
  const shownNumber = isCardMode ? cardNumber : number;
  const isGrid = isLayoutField(field);
  const navigate = useNavigate();
  const { formId } = useParams<{ formId: string }>();
  const permissions = useFormPermissions();
  const canReorder = permissions.canReorderFields();
  const setSelection = useFormBuilderStore((state) => state.setSelection);
  const conditions = useFormBuilderStore((state) => state.conditions);
  const { icon: Icon, category } = getFieldTypeConfig(field.type);
  const richTextContent =
    field instanceof RichTextFormField
      ? stripHtmlAndTruncate(field.content, field.content.length)
      : '';
  const readableRichTextContent = useReadableRecallText(richTextContent);
  const readableLabel = useReadableRecallText(
    'label' in field && typeof field.label === 'string' ? field.label : ''
  );
  const displayLabel = isGrid
    ? tGrid('block.title', { values: { count: field.columnWidths.length } })
    : field instanceof RichTextFormField
      ? (readableRichTextContent &&
          (readableRichTextContent.length > 30
            ? `${readableRichTextContent.slice(0, 30)}...`
            : readableRichTextContent)) ||
        t('richTextFallback')
      : readableLabel ||
        (field.type === FieldType.RICH_TEXT_FIELD ? t('richTextFallback') : field.type);

  const ruleCount = useMemo(
    () => getRulesForField(conditions, field.id).length,
    [conditions, field.id]
  );

  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `rail-existing-field-${field.id}`,
    data: {
      type: 'existing-field',
      field,
      pageId,
      index,
      ...(isGrid && { isGrid: true }),
    },
    disabled: !canReorder,
  });

  return (
    <div
      ref={setNodeRef}
      {...(canReorder
        ? { ...attributes, ...listeners }
        : {
            onKeyDown: (e: React.KeyboardEvent) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setSelection({ kind: 'field', fieldId: field.id, pageId });
              }
            },
          })}
      role="button"
      tabIndex={0}
      data-testid={`rail-field-${field.id}`}
      aria-pressed={isSelected}
      onClick={() => setSelection({ kind: 'field', fieldId: field.id, pageId })}
      className={cn(
        'group flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors',
        nested && 'pl-6',
        canReorder && 'cursor-grab active:cursor-grabbing',
        isDragging && 'opacity-40',
        isSelected
          ? 'bg-[var(--tf-faint)] font-medium text-[var(--tf-dark)]'
          : 'text-[var(--tf-muted)] hover:bg-[var(--tf-faint)] hover:text-[var(--tf-dark)]'
      )}
    >
      {collapse ? (
        <button
          type="button"
          data-testid={`rail-grid-toggle-${field.id}`}
          aria-expanded={collapse.expanded}
          aria-label={t(collapse.expanded ? 'grid.collapse' : 'grid.expand')}
          title={t(collapse.expanded ? 'grid.collapse' : 'grid.expand')}
          onClick={(e) => {
            e.stopPropagation();
            collapse.onToggle();
          }}
          // Keep Enter/Space on the toggle from reaching the row's selection or dnd-kit's keyboard drag
          onKeyDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--tf-muted)] hover:bg-[var(--tf-border-medium)] hover:text-[var(--tf-dark)]"
        >
          <ChevronRight className={cn('h-3 w-3 transition-transform', collapse.expanded && 'rotate-90')} />
        </button>
      ) : (
        <span className="w-4 shrink-0 text-center text-[10px] font-semibold text-[var(--tf-muted)]">
          {shownNumber}
        </span>
      )}
      {collapse && isCardMode && cardNumber !== undefined && (
        <span
          className="shrink-0 text-[10px] font-semibold text-[var(--tf-muted)]"
          data-testid={`rail-card-number-${field.id}`}
        >
          {cardNumber}
        </span>
      )}
      <span
        className={cn(
          'flex h-5 w-5 shrink-0 items-center justify-center rounded-md',
          getCategoryColor(category)
        )}
      >
        <Icon className="h-3 w-3" />
      </span>
      <span className="min-w-0 flex-1 truncate">{displayLabel}</span>
      {ruleCount > 0 && (
        <button
          type="button"
          data-testid={`rail-field-logic-badge-${field.id}`}
          title={t(ruleCount === 1 ? 'logicBadge.single' : 'logicBadge.multiple', {
            values: { count: ruleCount },
          })}
          aria-label={t(ruleCount === 1 ? 'logicBadge.single' : 'logicBadge.multiple', {
            values: { count: ruleCount },
          })}
          onClick={(e) => {
            e.stopPropagation();
            if (formId) navigate(`/dashboard/form/${formId}/builder/logic?ruleField=${field.id}`);
          }}
          onKeyDown={(e) => {
            // Stop Enter/Space from bubbling to the row's own onKeyDown (field
            // selection) or dnd-kit's keyboard-drag listener — this badge is a
            // separate, non-draggable control nested in the draggable row.
            e.stopPropagation();
          }}
          className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-amber-500 hover:bg-amber-100 dark:hover:bg-amber-900/30"
        >
          <Zap className="h-3 w-3" />
        </button>
      )}
    </div>
  );
};

export default RailFieldChip;
