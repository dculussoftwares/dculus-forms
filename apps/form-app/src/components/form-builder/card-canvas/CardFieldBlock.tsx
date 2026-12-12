import React, { useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { useDndContext, useDraggable } from '@dnd-kit/core';
import { FieldPreview, FormFieldRenderer, cardTitleClass, useCardStage, useFormTheme } from '@dculus/ui';
import { FieldType, type FillableFormField, type FormField } from '@dculus/types';
import type { GridTarget } from '../../../store/types/store.types';
import { RendererMode, cn } from '@dculus/utils';
import { useTranslation } from '../../../hooks/useTranslation';
import { useAnswerRecall } from '../../../hooks/useAnswerRecall';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { useQuizMode } from '../../../contexts/QuizModeContext';
import { useFieldActions } from '../tabs/useFieldActions';
import { CardFieldBar } from './CardFieldBar';
import { InlineFieldText } from './InlineText';
import { InlineChoices } from './InlineChoices';

const CHOICE_TYPES: string[] = [FieldType.SELECT_FIELD, FieldType.RADIO_FIELD, FieldType.CHECKBOX_FIELD];
const CONTROL_STYLES = { container: '', label: '', input: '', textarea: '', select: '', card: true, optionBadges: true };

// The live form keeps a grid card's controls at the normal size, without hotkey letters
const GRID_CONTROL_STYLES = { ...CONTROL_STYLES, card: false, optionBadges: false };

/** The answer control exactly as a respondent sees it, switched off. */
const ControlPreview: React.FC<{ field: FormField; placeholder: string; inGrid?: boolean }> = ({
  field,
  placeholder,
  inGrid,
}) => {
  const defaultValue = (field as { defaultValue?: unknown }).defaultValue;
  const { control } = useForm({ defaultValues: { [field.id]: defaultValue ?? '' } });
  // Title and description are the inline editors above, so the renderer gets neither
  const bare = Object.assign(Object.create(Object.getPrototypeOf(field)), field, {
    label: '',
    hint: '',
    placeholder,
  }) as FormField;
  // Switched off but not dimmed: the live form shows the same text at full strength
  return (
    <div
      className="pointer-events-none [&_button:disabled]:opacity-100 [&_input:disabled]:opacity-100 [&_textarea:disabled]:opacity-100 [&_[aria-disabled=true]]:opacity-100"
      data-testid="card-control-preview"
    >
      <FormFieldRenderer field={bare} control={control} fieldStyles={inGrid ? GRID_CONTROL_STYLES : CONTROL_STYLES} mode={RendererMode.BUILDER} />
    </div>
  );
};

/** Rich text above a question (or on its own card), editable in place once selected. */
const RichTextBlock: React.FC<{
  field: FormField;
  editable: boolean;
  onChange: (content: string) => void;
}> = ({ field, editable, onChange }) => {
  const { t } = useTranslation('pageBuilderTab');
  const recall = useAnswerRecall({ kind: 'field', fieldId: field.id });
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const flush = useRef(() => {
    clearTimeout(timer.current);
    if (pending.current === null) return;
    onChangeRef.current(pending.current);
    pending.current = null;
  }).current;
  useEffect(() => flush, [flush]);

  // Until selected it reads exactly as on the live form (theme and dark picture included)
  if (!editable) {
    const content = (field as { content?: string }).content ?? '';
    return (
      <ControlPreview
        field={Object.assign(Object.create(Object.getPrototypeOf(field)), field, { content: recall.readable(content) })}
        placeholder=""
      />
    );
  }

  return (
    <div onBlur={flush}>
      <FieldPreview
        field={field}
        disabled
        hideLabel
        showValidation={false}
        editableRichText
        onContentChange={(content) => {
          pending.current = content;
          clearTimeout(timer.current);
          timer.current = setTimeout(flush, 300);
        }}
        richTextPlaceholder={t('fieldCard.richTextPlaceholder')}
        displayText={recall.readable}
        richTextMentionFields={recall.options}
      />
    </div>
  );
};

/** One field of a card: its actions, inline title and description, and its control. */
export const CardFieldBlock: React.FC<{
  field: FormField;
  pageId: string;
  index: number;
  totalFields: number;
  /** The question the card is about: its actions stay visible. */
  isAnchor: boolean;
  number?: number;
  /** A question inside a grid column: normal-size title, moves stay in its column. */
  columnMoves?: { up?: GridTarget; down?: GridTarget };
}> = ({ field, pageId, index, totalFields, isAnchor, number, columnMoves }) => {
  const inGrid = columnMoves !== undefined;
  const { t } = useTranslation('pageBuilderTab');
  const actions = useFieldActions({ field, pageId, index, totalFields, columnMoves });
  const { canEdit, canReorder, isSelected } = actions;
  const isConnected = useFormBuilderStore((state) => state.isConnected);
  const readOnly = !canEdit || !isConnected;
  const { enabled: quiz } = useQuizMode();
  const stage = useCardStage();
  const theme = useFormTheme();
  const recall = useAnswerRecall({ kind: 'field', fieldId: field.id });
  const aiHighlighted = useFormBuilderStore((state) => state.aiHighlightedFieldId === field.id);

  const { active } = useDndContext();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `existing-field-${field.id}`,
    data: { type: 'existing-field', field, pageId, index },
    disabled: !canReorder,
  });

  const { label = '', hint = '', placeholder = '', validation } = field as Partial<FillableFormField>;
  const isRichText = field.type === FieldType.RICH_TEXT_FIELD;
  const hasText = 'label' in field;
  const isHidden = field.type === FieldType.HIDDEN_FIELD;

  return (
    <div
      ref={setNodeRef}
      data-testid={`draggable-field-${field.id}`}
      data-selected={isSelected || undefined}
      onClick={actions.select}
      onFocus={() => {
        if (!isSelected) actions.select();
      }}
      className={cn(
        'group/field rounded-xl',
        isDragging && 'opacity-40',
        active && 'pointer-events-auto',
        aiHighlighted && 'ring-2 ring-primary ring-offset-2'
      )}
    >
      <CardFieldBar
        field={field}
        pageId={pageId}
        actions={actions}
        dragHandleProps={canReorder ? { ...attributes, ...listeners } : undefined}
        className={
          isAnchor || isSelected ? undefined : 'opacity-0 group-hover/field:opacity-100 focus-within:opacity-100'
        }
      />
      {number !== undefined && (
        <p
          data-testid="card-number-badge"
          data-df-muted=""
          aria-label={t('cardMode.cardNumber', { values: { number } })}
          className="mb-1 text-sm font-semibold tabular-nums text-gray-500 dark:text-gray-400"
        >
          {number} →
        </p>
      )}
      {isRichText ? (
        <RichTextBlock field={field} editable={isSelected && !readOnly} onChange={actions.updateContent} />
      ) : (
        <>
          {hasText && (
            <div className="mb-1 flex items-start gap-1">
              <InlineFieldText
                pageId={pageId}
                fieldId={field.id}
                property="label"
                hug={!!validation?.required && !isHidden}
                value={label}
                readOnly={readOnly}
                placeholder={t('cardCanvas.titlePlaceholder')}
                ariaLabel={t('fieldCard.editQuestion')}
                className={cn(
                  inGrid ? 'text-sm font-medium leading-snug' : cardTitleClass(!!stage?.narrow),
                  theme.tokens.headingFont && 'font-[family-name:var(--df-font-heading)]'
                )}
              />
              {validation?.required && !isHidden && (
                <span className={cn('text-red-500', inGrid ? 'text-sm' : 'pt-1 text-2xl')} title={t('fieldCard.requiredFieldTooltip')}>
                  *
                </span>
              )}
            </div>
          )}
          {hasText && !isHidden && (!readOnly || hint) && (
            <div className="mb-3">
              <InlineFieldText
                pageId={pageId}
                fieldId={field.id}
                property="hint"
                value={hint}
                readOnly={readOnly}
                placeholder={t('cardCanvas.hintPlaceholder')}
                ariaLabel={t('cardCanvas.hintLabel')}
                className={cn('text-gray-600 dark:text-gray-300', inGrid ? 'text-xs' : 'text-base')}
              />
            </div>
          )}
          {CHOICE_TYPES.includes(field.type) ? (
            <InlineChoices pageId={pageId} field={field} readOnly={readOnly} quiz={quiz} />
          ) : isHidden ? (
            <FieldPreview field={field} disabled hideLabel showValidation={false} />
          ) : (
            <ControlPreview
              key={JSON.stringify((field as { defaultValue?: unknown }).defaultValue ?? '')}
              field={field}
              placeholder={recall.readable(placeholder)}
              inGrid={inGrid}
            />
          )}
        </>
      )}
    </div>
  );
};
