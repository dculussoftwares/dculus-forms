import React from 'react';
import { useNavigate, useParams, useLocation } from 'react-router';
import { FieldPreview, Button, Badge, Switch, toast, RecallTextPreview } from '@dculus/ui';
import { FieldType, FormField, FormPage, FillableFormField, hasRecallTokens, isGradableFieldType, isLayoutField } from '@dculus/types';
import { cn } from '@dculus/utils';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { useConditionReferenceCounts } from '../../../hooks/useConditionReferenceCounts';
import { useTranslation } from '../../../hooks/useTranslation';
import { useAnswerRecall } from '../../../hooks/useAnswerRecall';
import { RecallInput } from '../recall/RecallInput';
import { useQuizMode } from '../../../contexts/QuizModeContext';
import { hasAnswerKey } from '../../../utils/quizGrading';
import type { GridTarget } from '../../../store/types/store.types';
import { CompactCardMenu } from './CompactCardMenu';
import { CardNumberBadge, useCardNumber } from './CardNumberBadge';
import { CanvasStylePopover } from '../design/CanvasStylePopover';
import { useCanvasStyleStore } from '../../../store/useCanvasStyleStore';

import { useFormPermissions } from '../../../hooks/useFormPermissions';
import {
  useDraggable,
  useDndContext,
} from '@dnd-kit/core';
import {
  GripVertical,
  Trash2,
  Settings,
  Copy,
  ArrowUp,
  ArrowDown,
  Link2,
  AlertTriangle,
  Pencil,
} from 'lucide-react';
import { PageActionsSelector } from '../PageActionsSelector';

// =============================================================================
// Field Type Configuration
// =============================================================================

// Icon/colour mapping moved to shared/fieldTypeVisuals so pure consumers (and
// their tests) can use it without pulling in this component's dependency graph.
// Re-exported here because the rail, field library and Logic tab import it from
// this module today.
import { getFieldTypeConfig, getCategoryColor } from '../shared/fieldTypeVisuals';

export { getFieldTypeConfig, getCategoryColor };

// =============================================================================
// FieldCard
// =============================================================================

/**
 * FieldCard - Displays a single existing field with optional drag handle
 */
export type FieldCardDensity = 'default' | 'compact';

export const FieldCard: React.FC<{
  field: FormField;
  pageId: string;
  index: number;
  totalFields: number;
  pages: FormPage[];
  isDragging?: boolean;
  isSelected?: boolean;
  dragHandleProps?: React.HTMLAttributes<HTMLDivElement>;
  onClick?: () => void;
  onDelete?: () => void;
  onDuplicate?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onMoveToPage?: (targetPageId: string) => void;
  onCopyToPage?: (targetPageId: string) => void;
  onUpdateLabel?: (newLabel: string) => void;
  onToggleRequired?: (required: boolean) => void;
  onUpdateContent?: (newContent: string) => void;
  isAnyDragActive?: boolean;
  isRecentlyDropped?: boolean;
  isDelayingExpansion?: boolean;
  /** `compact` is the narrow variant used inside grid columns (§8.3). */
  density?: FieldCardDensity;
}> = ({
  field,
  pageId,
  index,
  totalFields,
  pages,
  isDragging = false,
  isSelected = false,
  dragHandleProps,
  onClick,
  onDelete,
  onDuplicate,
  onMoveUp,
  onMoveDown,
  onMoveToPage,
  onCopyToPage,
  onUpdateLabel,
  onToggleRequired,
  onUpdateContent,
  isAnyDragActive = false,
  isRecentlyDropped = false,
  isDelayingExpansion = false,
  density = 'default',
}) => {
  const isCompact = density === 'compact';
  // Get label for fillable fields, or use type name for others
  const typeConfig = getFieldTypeConfig(field.type);
  const label: string =
    'label' in field && typeof field.label === 'string' && field.label
      ? field.label
      : typeConfig.label;

  const isFillable = !isLayoutField(field) && 'validation' in field;
  const isRequired = isFillable && Boolean((field as FillableFormField).validation?.required);
  const hasLabel = 'label' in field;
  const fillableField = field as Partial<FillableFormField>;
  const richTextContent = 'content' in field ? field.content : undefined;
  const hasRecallText = [
    label,
    fillableField.hint,
    fillableField.placeholder,
    richTextContent,
  ].some(hasRecallTokens);
  const shouldLoadRecall =
    hasRecallText ||
    (field.type === FieldType.RICH_TEXT_FIELD && isSelected && Boolean(onUpdateContent));
  const recall = useAnswerRecall(
    isLayoutField(field) ? null : { kind: 'field', fieldId: field.id },
    pages,
    shouldLoadRecall
  );
  // Plain-text surfaces (tooltips, the compact strip) read "Thanks [Full name]!"
  const readableLabel = recall.readable(label);
  const recallIssueCount = hasLabel && hasRecallText
    ? (['label', 'hint', 'placeholder'] as const).reduce(
        (count, key) => count + recall.issuesOf((field as Partial<FillableFormField>)[key]).length,
        0
      )
    : 0;
  const toggleCanvasStyle = useCanvasStyleStore((s) => s.toggle);

  const [isEditingLabel, setIsEditingLabel] = React.useState(false);
  const [draftLabel, setDraftLabel] = React.useState(label);

  React.useEffect(() => {
    setDraftLabel(label);
  }, [label]);

  const handleSaveLabel = () => {
    setIsEditingLabel(false);
    const trimmed = draftLabel.trim();
    if (trimmed && trimmed !== label && onUpdateLabel) {
      onUpdateLabel(trimmed);
    } else {
      setDraftLabel(label);
    }
  };

  const handleCancelLabel = () => {
    setIsEditingLabel(false);
    setDraftLabel(label);
  };

  // Debounced rich text content updates
  const pendingContentRef = React.useRef<string | null>(null);
  const debounceTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushContentChange = React.useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (pendingContentRef.current !== null && onUpdateContent) {
      const contentToSave = pendingContentRef.current;
      pendingContentRef.current = null;
      onUpdateContent(contentToSave);
    }
  }, [onUpdateContent]);

  const handleContentChange = React.useCallback(
    (newContent: string) => {
      pendingContentRef.current = newContent;
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        flushContentChange();
      }, 300);
    },
    [flushContentChange]
  );

  React.useEffect(() => {
    return () => {
      flushContentChange();
    };
  }, [flushContentChange]);

  // Get field type config for icon and category
  const Icon = typeConfig.icon;
  const categoryColor = getCategoryColor(typeConfig.category);

  // Show compact view when any drag is active OR during expansion delay
  const shouldShowCompact = isAnyDragActive || isDelayingExpansion;

  // AI highlight ring + auto-scroll
  const aiHighlightedFieldId = useFormBuilderStore((s) => s.aiHighlightedFieldId);
  const isAIHighlighted = aiHighlightedFieldId === field.id;
  const cardRef = React.useRef<HTMLDivElement>(null);

  // Logic cross-reference chip — see issue #168
  const { t } = useTranslation('pageBuilderTab');
  // The signature pad's own text, translated (only the signature field reads it)
  const signatureLabels = {
    draw: t('fieldCard.signature.draw'),
    type: t('fieldCard.signature.type'),
    clear: t('fieldCard.signature.clear'),
    undo: t('fieldCard.signature.undo'),
    replace: t('fieldCard.signature.replace'),
    drawArea: t('fieldCard.signature.drawArea'),
    drawHint: t('fieldCard.signature.drawHint'),
    typeLabel: t('fieldCard.signature.typeLabel'),
    typePlaceholder: t('fieldCard.signature.typePlaceholder'),
    onFile: t('fieldCard.signature.onFile'),
    signed: t('fieldCard.signature.signed'),
  };
  const addressLabels = {
    line1: t('fieldCard.address.line1'),
    line2: t('fieldCard.address.line2'),
    city: t('fieldCard.address.city'),
    state: t('fieldCard.address.state'),
    postalCode: t('fieldCard.address.postalCode'),
    country: t('fieldCard.address.country'),
  };
  const rankingLabels = {
    unranked: t('fieldCard.ranking.unranked'),
    keepOrder: t('fieldCard.ranking.keepOrder'),
    clear: t('fieldCard.ranking.clear'),
    moveUp: t('fieldCard.ranking.moveUp'),
    moveDown: t('fieldCard.ranking.moveDown'),
    list: t('fieldCard.ranking.list'),
    moved: t('fieldCard.ranking.moved'),
    dragStart: t('fieldCard.ranking.dragStart'),
    dropped: t('fieldCard.ranking.dropped'),
    kept: t('fieldCard.ranking.kept'),
    cleared: t('fieldCard.ranking.cleared'),
  };
  const { t: tQuiz } = useTranslation('quizGrading');
  const { t: tDesign } = useTranslation('designDrawer');
  const { t: tRecall } = useTranslation('answerRecall');
  const { t: tTypes } = useTranslation('conditions');
  // `typeConfig.label` is an English literal; show the translated type name when there is one
  const translatedTypeName = tTypes(`fieldTypeNames.${field.type}`);
  const typeName = translatedTypeName === `fieldTypeNames.${field.type}` ? typeConfig.label : translatedTypeName;
  const navigate = useNavigate();
  const location = useLocation();
  const { formId } = useParams<{ formId: string }>();
  const conditions = useFormBuilderStore((s) => s.conditions);
  const { fieldRuleCounts } = useConditionReferenceCounts(conditions);
  const fieldRuleCount = fieldRuleCounts.get(field.id) ?? 0;

  // Quiz points badge / "no answer key" marker — only when quiz mode is on for
  // this form (additive guarantee, GitHub epic #289): with no QuizModeProvider,
  // or `settings.quiz?.enabled` false, `isQuizModeEnabled` is false and this
  // block renders nothing, same as before Story 08 shipped.
  const { enabled: isQuizModeEnabled } = useQuizMode();
  const isGradable = isQuizModeEnabled && isGradableFieldType(field.type);
  const grading = isGradable ? (field as FillableFormField).grading : undefined;
  const isKeyed = isGradable && hasAnswerKey(grading);

  const handleRuleCountClick = (e: React.SyntheticEvent) => {
    e.stopPropagation();
    if (formId) {
      navigate(`/dashboard/form/${formId}/builder/conditions${location.search}`);
    }
  };

  const handleRuleCountKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleRuleCountClick(e);
    }
  };

  React.useEffect(() => {
    if (isAIHighlighted && cardRef.current) {
      cardRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [isAIHighlighted]);

  // Scroll the field into view when it becomes selected (e.g. clicked from the
  // rail's page/field list) — without this, selecting a field below the fold
  // (or above it) only shows the selection ring once the user manually scrolls.
  React.useEffect(() => {
    if (isSelected && cardRef.current) {
      cardRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [isSelected]);

  return (
    <div
      ref={cardRef}
      onClick={onClick}
      className={`
        ${isCompact ? 'px-3 py-3' : 'px-4 py-3.5'} bg-white dark:bg-card rounded-xl transition-all duration-150 group
        ${
          isDragging
            ? 'opacity-40'
            : isRecentlyDropped
              ? 'shadow-md'
              : isSelected
                ? ''
                : 'cursor-pointer hover:shadow-sm'
        }
        ${isAIHighlighted ? 'ring-2 ring-primary ring-offset-2 transition-all duration-300' : ''}
      `}
      style={{
        border: isDragging
          ? '1px solid rgba(81,76,84,0.25)'
          : isRecentlyDropped
            ? '1px solid rgba(60,50,62,0.30)'
            : isSelected
              ? '1.5px solid #3c323e'
              : '1px solid rgba(81,76,84,0.10)',
        boxShadow: isSelected
          ? '0 0 0 3px rgba(60,50,62,0.08), 0 1px 4px rgba(60,50,62,0.06)'
          : isRecentlyDropped
            ? '0 4px 12px rgba(60,50,62,0.10)'
            : '0 1px 3px rgba(60,50,62,0.05)',
      }}
      data-testid={`draggable-field-${field.id}`}
    >
      {/* Header row — always visible in both compact and expanded states */}
      <div className={cn('flex items-center justify-between w-full', isCompact ? 'gap-1.5' : 'gap-3')}>
        <div className={cn('flex items-center min-w-0 flex-1', isCompact ? 'gap-1.5' : 'gap-2.5')}>
          {dragHandleProps && (
            <div
              {...dragHandleProps}
              className="flex-shrink-0 p-1 -ml-1 cursor-grab rounded-md transition-colors hover:bg-[var(--tf-tab-bg)]"
              title="Drag to reorder"
              onClick={(e) => e.stopPropagation()}
            >
              <GripVertical className="w-4 h-4 text-muted-foreground dark:text-gray-500" />
            </div>
          )}

          <div
            className={`flex-shrink-0 w-7 h-7 rounded-lg flex items-center justify-center ${categoryColor}`}
          >
            <Icon className="w-3.5 h-3.5" />
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            {isCompact ? (
              <span
                className="min-w-0 text-xs font-semibold leading-snug text-[#3c323e] dark:text-white line-clamp-2 break-words [overflow-wrap:anywhere]"
                title={readableLabel}
              >
                <RecallTextPreview text={label} describe={recall.describe} />
                {isRequired && (
                  <span
                    className="text-[#ce5d55] ml-0.5"
                    title={t('fieldCard.requiredFieldTooltip', { defaultValue: 'Required field' })}
                  >
                    *
                  </span>
                )}
              </span>
            ) : (
            <span className="text-xs font-semibold text-[#3c323e] dark:text-white">
              {typeName}
            </span>
            )}

            {/* In compact / dragging mode, show truncated label so reordering is identifiable */}
            {shouldShowCompact && !isCompact && (
              <>
                <span className="text-xs text-[#655d67] dark:text-gray-400">·</span>
                <span className="text-xs text-[#655d67] dark:text-gray-400 truncate max-w-[200px]">
                  {readableLabel}
                </span>
              </>
            )}

            {isGradable && isKeyed && (
              <Badge
                variant="outline"
                data-testid={`field-points-badge-${field.id}`}
                title={tQuiz('fieldCard.pointsBadgeTooltip', {
                  values: { count: grading?.pointValue ?? 0 },
                })}
                className="gap-1 px-1.5 py-0 text-[10px] leading-4"
              >
                {tQuiz('fieldCard.pointsBadge', { values: { count: grading?.pointValue ?? 0 } })}
              </Badge>
            )}
            {isGradable && !isKeyed && (
              <Badge
                variant="outline"
                data-testid={`field-no-key-badge-${field.id}`}
                title={tQuiz('fieldCard.noKeyBadgeTooltip')}
                className="gap-1 px-1.5 py-0 text-[10px] leading-4 text-amber-600 dark:text-amber-400 border-amber-300 dark:border-amber-700"
              >
                <AlertTriangle className="w-2.5 h-2.5" />
                {tQuiz('fieldCard.noKeyBadge')}
              </Badge>
            )}
            {recallIssueCount > 0 && (
              <Badge
                variant="outline"
                data-testid={`field-recall-issue-${field.id}`}
                title={tRecall('issueBadge')}
                className="gap-1 px-1.5 py-0 text-[10px] leading-4 text-amber-600 dark:text-amber-400 border-amber-300 dark:border-amber-700"
              >
                <AlertTriangle className="w-2.5 h-2.5" />
                {tRecall('issueBadge')}
              </Badge>
            )}
            {fieldRuleCount > 0 && (
              <Badge
                variant="outline"
                role="button"
                tabIndex={0}
                onClick={handleRuleCountClick}
                onKeyDown={handleRuleCountKeyDown}
                data-testid={`field-rule-count-${field.id}`}
                title={t('ruleReferences.tooltip', { values: { count: fieldRuleCount } })}
                className="gap-1 px-1.5 py-0 text-[10px] leading-4 cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Link2 className="w-2.5 h-2.5" />
                {t(
                  fieldRuleCount === 1 ? 'ruleReferences.single' : 'ruleReferences.multiple',
                  { values: { count: fieldRuleCount } }
                )}
              </Badge>
            )}
          </div>
        </div>

        {/* Right side of header: Required Toggle (compact cards use the ⋯ menu instead) */}
        {isCompact && (
          <CompactCardMenu
            fieldId={field.id}
            pages={pages}
            currentPageId={pageId}
            onSettings={onClick}
            onMoveUp={onMoveUp}
            onMoveDown={onMoveDown}
            onDuplicate={onDuplicate}
            onMoveToPage={onMoveToPage}
            onCopyToPage={onCopyToPage}
            onDelete={onDelete}
          />
        )}
        {/* A hidden field is never shown to respondents, so it can't be required of them */}
        {!isCompact && isFillable && field.type !== FieldType.HIDDEN_FIELD && onToggleRequired && (
          <div
            className="flex-shrink-0 flex items-center gap-1.5 select-none"
            onClick={(e) => e.stopPropagation()}
            data-testid={`field-required-toggle-${field.id}`}
          >
            <span
              onClick={() => onToggleRequired(!isRequired)}
              className={cn(
                'text-xs cursor-pointer transition-colors',
                isRequired
                  ? 'text-[#3c323e] dark:text-white font-medium'
                  : 'text-[#655d67] dark:text-gray-400 hover:text-[#3c323e] dark:hover:text-white'
              )}
            >
              {t('fieldCard.required', { defaultValue: 'Required' })}
              {isRequired && <span className="text-[#ce5d55] font-semibold ml-0.5">*</span>}
            </span>
            <Switch
              checked={isRequired}
              onCheckedChange={onToggleRequired}
              className="scale-75 origin-right cursor-pointer"
              aria-label={t('fieldCard.required', { defaultValue: 'Required' })}
            />
          </div>
        )}
      </div>

      {/* Animated expansion panel — collapses to zero height during drag */}
      <div
        className="grid"
        style={{
          gridTemplateRows: shouldShowCompact ? '0fr' : '1fr',
          transition: 'grid-template-rows 300ms ease-out',
        }}
      >
        <div className="overflow-hidden">
          <div className={isCompact ? 'pt-2.5 space-y-2.5' : 'pt-3 space-y-2.5'}>
            {/* Field Preview & In-place Question Title */}
            <div className={isCompact ? undefined : 'pl-9 pr-1'} data-testid={`field-content-${index + 1}`}>
              <div
                className="px-3 py-2.5 rounded-lg"
                style={{
                  backgroundColor: 'var(--tf-faint)',
                  border: '1px solid var(--tf-border-faint)',
                }}
              >
                {/* Single Question Title - In-place editing */}
                {hasLabel && (
                  isEditingLabel ? (
                    <div className="mb-2" onClick={(e) => e.stopPropagation()}>
                      <RecallInput
                        location={{ kind: 'field', fieldId: field.id }}
                        value={draftLabel}
                        onChange={setDraftLabel}
                        onBlur={handleSaveLabel}
                        onEnter={handleSaveLabel}
                        onEscape={handleCancelLabel}
                        ariaLabel={t('fieldCard.editQuestion', { defaultValue: 'Edit question title' })}
                        className="font-medium text-[#3c323e] dark:text-white bg-white dark:bg-gray-800 border-[var(--tf-border-strong)] shadow-xs"
                        autoFocus
                        data-testid={`field-label-editor-${field.id}`}
                      />
                    </div>
                  ) : (
                    <div
                      role={onUpdateLabel ? 'button' : undefined}
                      tabIndex={onUpdateLabel ? 0 : undefined}
                      className={cn(
                        'text-sm font-medium flex items-start gap-1.5 text-[#4c414e] dark:text-white group/label cursor-text mb-2',
                        onUpdateLabel && 'hover:underline decoration-dashed decoration-gray-400 underline-offset-2 focus:outline-none focus:ring-1 focus:ring-primary rounded px-0.5'
                      )}
                      onClick={(e) => {
                        if (onUpdateLabel) {
                          e.stopPropagation();
                          setIsEditingLabel(true);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (onUpdateLabel && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          e.stopPropagation();
                          setIsEditingLabel(true);
                        }
                      }}
                      title={
                        onUpdateLabel
                          ? t('fieldCard.clickToEdit', { defaultValue: 'Click to edit label' })
                          : undefined
                      }
                    >
                      <span className="min-w-0 leading-snug break-words [overflow-wrap:anywhere]">
                        <RecallTextPreview text={label} describe={recall.describe} />
                      </span>
                      {isRequired && (
                        <span
                          className="text-[#ce5d55] text-sm flex-shrink-0"
                          title={t('fieldCard.requiredFieldTooltip', { defaultValue: 'Required field' })}
                        >
                          *
                        </span>
                      )}
                      {onUpdateLabel && (
                        <Pencil className="w-3 h-3 mt-1 flex-shrink-0 text-[#655d67] opacity-0 group-hover/label:opacity-100 transition-opacity ml-0.5" />
                      )}
                    </div>
                  )
                )}

                {/* Field Input (label suppressed if hasLabel to eliminate duplicate) */}
                <CanvasStylePopover target="input" instanceId={field.id}>
                <div
                  data-testid={`field-input-style-target-${field.id}`}
                  title={isSelected && isFillable ? tDesign('brandStyle.canvasStyle.hint') : undefined}
                  className="relative"
                  onBlur={() => {
                    flushContentChange();
                  }}
                  // Selecting happens on the first click; a click on an already-selected field's input opens the style popover.
                  onClick={() => isSelected && isFillable && toggleCanvasStyle('input', field.id)}
                >
                  {/* Disabled controls swallow clicks, so this overlay lets them reach the card and this wrapper. */}
                  {isFillable && <div aria-hidden="true" className="absolute inset-0 z-10 cursor-pointer" />}
                  <FieldPreview
                    field={field}
                    disabled={true}
                    showValidation={false}
                    hideLabel={hasLabel}
                    editableRichText={isSelected && Boolean(onUpdateContent)}
                    onContentChange={onUpdateContent ? handleContentChange : undefined}
                    richTextPlaceholder={t('fieldCard.richTextPlaceholder', { defaultValue: 'Type rich text content here...' })}
                    displayText={recall.readable}
                    richTextMentionFields={recall.options}
                    signatureLabels={signatureLabels}
                    addressLabels={addressLabels}
                    rankingLabels={rankingLabels}
                  />
                </div>
                </CanvasStylePopover>
              </div>
            </div>

            {/* Actions — fade in on hover */}
            {!isCompact && (
            <div className="pl-9 pr-1">
              <div className="flex items-center space-x-0.5 opacity-0 group-hover:opacity-100 transition-opacity duration-100">
                {onClick && (
                  <Button
                    variant="ghost"
                    onClick={(e) => { e.stopPropagation(); onClick(); }}
                    className="p-1.5 rounded-lg h-auto"
                    title="Field settings"
                    data-testid={`field-settings-button-${index + 1}`}
                  >
                    <Settings className="w-4 h-4" />
                  </Button>
                )}
                {onMoveUp && index > 0 && (
                  <Button
                    variant="ghost"
                    onClick={(e) => { e.stopPropagation(); onMoveUp(); }}
                    className="p-1.5 rounded-lg h-auto"
                    title="Move Up"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </Button>
                )}
                {onMoveDown && index < totalFields - 1 && (
                  <Button
                    variant="ghost"
                    onClick={(e) => { e.stopPropagation(); onMoveDown(); }}
                    className="p-1.5 rounded-lg h-auto"
                    title="Move Down"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </Button>
                )}
                {onDuplicate && (
                  <Button
                    variant="ghost"
                    onClick={(e) => { e.stopPropagation(); onDuplicate(); }}
                    className="p-1.5 rounded-lg h-auto"
                    title="Duplicate Field"
                  >
                    <Copy className="w-4 h-4" />
                  </Button>
                )}
                {pages.length > 1 && onMoveToPage && onCopyToPage && (
                  <PageActionsSelector
                    pages={pages}
                    currentPageId={pageId}
                    triggerElement={
                      <Button
                        variant="ghost"
                        onClick={(e) => e.stopPropagation()}
                        className="p-1.5 rounded-lg h-auto"
                        title="Move/Copy to another page"
                      >
                        <ArrowUp className="w-4 h-4 rotate-90" />
                      </Button>
                    }
                    onMoveToPage={onMoveToPage}
                    onCopyToPage={onCopyToPage}
                  />
                )}
                {onDelete && (
                  <Button
                    variant="ghost"
                    onClick={(e) => { e.stopPropagation(); onDelete(); }}
                    className="p-1.5 text-muted-foreground hover:text-destructive hover:bg-[var(--tf-error-bg)] dark:hover:bg-red-950/30 rounded-lg h-auto"
                    title="Delete field"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                )}
              </div>
            </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// =============================================================================
// DraggableFieldCard
// =============================================================================

/**
 * DraggableFieldCard - Wrapper that makes FieldCard draggable via grip handle
 */
export const DraggableFieldCard: React.FC<{
  field: FormField;
  index: number;
  pageId: string;
  totalFields: number;
  isRecentlyDropped?: boolean;
  isDelayingExpansion?: boolean;
  density?: FieldCardDensity;
  /** Grid children: one-step moves inside their column (absent = no neighbour that way). */
  columnMoves?: { up?: GridTarget; down?: GridTarget };
}> = ({
  field,
  index,
  pageId,
  totalFields,
  isRecentlyDropped = false,
  isDelayingExpansion = false,
  density,
  columnMoves,
}) => {
  const permissions = useFormPermissions();
  const canEdit = permissions.canEditFields();
  const canReorder = permissions.canReorderFields();
  const cardNumber = useCardNumber(field.id);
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

  // Detect if ANY drag is active
  const { active } = useDndContext();
  const isAnyDragActive = !!active;

  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `existing-field-${field.id}`,
    data: {
      type: 'existing-field',
      field,
      pageId,
      index,
    },
    disabled: !canReorder,
  });

  const isSelected = selectedFieldId === field.id;

  const handleClick = () => {
    setSelectedField(field.id);
  };

  const handleDelete = () => {
    const deletedField = field;
    const deletedIndex = index;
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
            const restored = restoreField(pageId, deletedField, deletedIndex);
            if (restored) {
              setSelectedField(deletedField.id);
            }
          },
        },
      });
    }
  };

  const handleUpdateLabel = (newLabel: string) => {
    updateField(pageId, field.id, { label: newLabel });
  };

  const handleDuplicate = () => {
    duplicateField(pageId, field.id);
  };

  const handleMoveUp = () => {
    if (index > 0) {
      reorderFields(pageId, index, index - 1);
    }
  };

  const handleMoveDown = () => {
    if (index < totalFields - 1) {
      reorderFields(pageId, index, index + 1);
    }
  };

  const placeInColumn = (target: GridTarget) => () => {
    placeField({ pageId, fieldId: field.id, target });
  };
  const isGridChild = columnMoves !== undefined;
  const moveUp = isGridChild
    ? columnMoves.up && placeInColumn(columnMoves.up)
    : index > 0
      ? handleMoveUp
      : undefined;
  const moveDown = isGridChild
    ? columnMoves.down && placeInColumn(columnMoves.down)
    : index < totalFields - 1
      ? handleMoveDown
      : undefined;

  const handleMoveToPage = (targetPageId: string) => {
    moveFieldBetweenPages(pageId, targetPageId, field.id);
  };

  const handleCopyToPage = (targetPageId: string) => {
    copyFieldToPage(pageId, targetPageId, field.id);
  };

  const isFillable = !isLayoutField(field) && 'validation' in field;
  const hasLabel = 'label' in field;

  const handleToggleRequired = (newRequired: boolean) => {
    if (!canEdit || !isFillable) return;
    const currentValidation = (field as FillableFormField).validation || {};
    updateField(pageId, field.id, {
      validation: {
        ...currentValidation,
        required: newRequired,
      },
    });
  };

  const handleUpdateContent = React.useCallback(
    (newContent: string) => {
      if (!canEdit) return;
      updateField(pageId, field.id, { content: newContent });
    },
    [canEdit, updateField, pageId, field.id]
  );

  return (
    <div ref={setNodeRef} className={cardNumber !== undefined ? 'relative' : undefined}>
      <CardNumberBadge number={cardNumber} />
      <FieldCard
        field={field}
        pageId={pageId}
        index={index}
        totalFields={totalFields}
        pages={pages}
        isDragging={isDragging}
        isSelected={isSelected}
        isAnyDragActive={isAnyDragActive}
        isRecentlyDropped={isRecentlyDropped}
        isDelayingExpansion={isDelayingExpansion}
        density={density}
        dragHandleProps={
          canReorder ? { ...attributes, ...listeners } : undefined
        }
        onClick={handleClick}
        onDelete={canEdit ? handleDelete : undefined}
        onDuplicate={canEdit ? handleDuplicate : undefined}
        onMoveUp={canReorder ? moveUp : undefined}
        onMoveDown={canReorder ? moveDown : undefined}
        onMoveToPage={canEdit ? handleMoveToPage : undefined}
        onCopyToPage={canEdit ? handleCopyToPage : undefined}
        onUpdateLabel={canEdit && hasLabel ? handleUpdateLabel : undefined}
        onToggleRequired={canEdit && isFillable ? handleToggleRequired : undefined}
        onUpdateContent={canEdit ? handleUpdateContent : undefined}
      />
    </div>
  );
};
