import React from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { ArrowDown, ArrowRightLeft, ArrowUp, Copy, GripVertical, Link2, Trash2, AlertTriangle } from 'lucide-react';
import { Badge, Switch } from '@dculus/ui';
import { FieldType, type FillableFormField, type FormField, isGradableFieldType } from '@dculus/types';
import { cn } from '@dculus/utils';
import { useTranslation } from '../../../hooks/useTranslation';
import { useConditionReferenceCounts } from '../../../hooks/useConditionReferenceCounts';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { useQuizMode } from '../../../contexts/QuizModeContext';
import { hasAnswerKey } from '../../../utils/quizGrading';
import { PageActionsSelector } from '../PageActionsSelector';
import { getFieldTypeConfig } from '../shared/fieldTypeVisuals';
import type { useFieldActions } from '../tabs/useFieldActions';

const BUTTON_CLASS =
  'inline-flex h-7 w-7 items-center justify-center rounded-md text-gray-500 hover:bg-gray-500/15 hover:text-gray-900 disabled:opacity-30 dark:text-gray-300 dark:hover:text-white';

/** Everything that can be done to a question on the card canvas, always within reach. */
export const CardFieldBar: React.FC<{
  field: FormField;
  pageId: string;
  actions: ReturnType<typeof useFieldActions>;
  dragHandleProps?: React.HTMLAttributes<HTMLElement>;
  className?: string;
}> = ({ field, pageId, actions, dragHandleProps, className }) => {
  const { t } = useTranslation('pageBuilderTab');
  const { t: tTypes } = useTranslation('conditions');
  const { t: tQuiz } = useTranslation('quizGrading');
  const typeConfig = getFieldTypeConfig(field.type);
  const translated = tTypes(`fieldTypeNames.${field.type}`);
  const typeName = translated === `fieldTypeNames.${field.type}` ? typeConfig.label : translated;
  const Icon = typeConfig.icon;

  const { enabled: quiz } = useQuizMode();
  const gradable = quiz && isGradableFieldType(field.type);
  const grading = gradable ? (field as FillableFormField).grading : undefined;
  const conditions = useFormBuilderStore((state) => state.conditions);
  const ruleCount = useConditionReferenceCounts(conditions).fieldRuleCounts.get(field.id) ?? 0;
  const navigate = useNavigate();
  const location = useLocation();
  const { formId } = useParams<{ formId: string }>();
  const required = actions.isFillable && Boolean((field as FillableFormField).validation?.required);

  return (
    <div
      data-testid={`card-field-actions-${field.id}`}
      onClick={(event) => event.stopPropagation()}
      className={cn(
        'mb-2 flex flex-wrap items-center gap-1 rounded-lg border border-gray-200 bg-white px-1.5 py-1 text-gray-700 shadow-sm dark:border-white/20 dark:bg-gray-800 dark:text-gray-200',
        className
      )}
    >
      {dragHandleProps && (
        <button type="button" {...dragHandleProps} aria-label={t('cardCanvas.drag')} title={t('cardCanvas.drag')} className={cn(BUTTON_CLASS, 'cursor-grab')}>
          <GripVertical className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
      <span className="inline-flex items-center gap-1.5 px-1 text-xs font-semibold">
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        {typeName}
      </span>
      {gradable && hasAnswerKey(grading) && (
        <Badge variant="outline" data-testid={`field-points-badge-${field.id}`} className="px-1.5 py-0 text-[10px] leading-4">
          {tQuiz('fieldCard.pointsBadge', { values: { count: grading?.pointValue ?? 0 } })}
        </Badge>
      )}
      {gradable && !hasAnswerKey(grading) && (
        <Badge
          variant="outline"
          data-testid={`field-no-key-badge-${field.id}`}
          title={tQuiz('fieldCard.noKeyBadgeTooltip')}
          className="gap-1 border-amber-300 px-1.5 py-0 text-[10px] leading-4 text-amber-700 dark:border-amber-700 dark:text-amber-300"
        >
          <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
          {tQuiz('fieldCard.noKeyBadge')}
        </Badge>
      )}
      {ruleCount > 0 && (
        <button
          type="button"
          data-testid={`field-rule-count-${field.id}`}
          title={t('ruleReferences.tooltip', { values: { count: ruleCount } })}
          onClick={() => formId && navigate(`/dashboard/form/${formId}/builder/conditions${location.search}`)}
          className="inline-flex items-center gap-1 rounded-full border border-gray-300 px-1.5 text-[10px] font-semibold leading-4 hover:bg-gray-500/10 dark:border-white/30"
        >
          <Link2 className="h-2.5 w-2.5" aria-hidden="true" />
          {t(ruleCount === 1 ? 'ruleReferences.single' : 'ruleReferences.multiple', { values: { count: ruleCount } })}
        </button>
      )}
      <span className="flex-1" />
      {/* A hidden field is never shown to respondents, so it can't be required of them */}
      {actions.toggleRequired && field.type !== FieldType.HIDDEN_FIELD && (
        <span className="mr-1 inline-flex items-center gap-1 text-xs" data-testid={`field-required-toggle-${field.id}`}>
          {t('fieldCard.required')}
          <Switch checked={required} onCheckedChange={actions.toggleRequired} className="origin-right scale-75" aria-label={t('fieldCard.required')} />
        </span>
      )}
      {actions.moveUp && (
        <button type="button" onClick={actions.moveUp} aria-label={t('cardCanvas.moveUp')} title={t('cardCanvas.moveUp')} className={BUTTON_CLASS}>
          <ArrowUp className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
      {actions.moveDown && (
        <button type="button" onClick={actions.moveDown} aria-label={t('cardCanvas.moveDown')} title={t('cardCanvas.moveDown')} className={BUTTON_CLASS}>
          <ArrowDown className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
      {actions.duplicate && (
        <button type="button" onClick={actions.duplicate} aria-label={t('cardCanvas.duplicate')} title={t('cardCanvas.duplicate')} className={BUTTON_CLASS}>
          <Copy className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
      {actions.pages.length > 1 && actions.moveToPage && actions.copyToPage && (
        <PageActionsSelector
          pages={actions.pages}
          currentPageId={pageId}
          triggerElement={
            <button type="button" aria-label={t('cardCanvas.moveToPage')} title={t('cardCanvas.moveToPage')} className={BUTTON_CLASS}>
              <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          }
          onMoveToPage={actions.moveToPage}
          onCopyToPage={actions.copyToPage}
        />
      )}
      {actions.remove && (
        <button type="button" onClick={actions.remove} aria-label={t('cardCanvas.delete')} title={t('cardCanvas.delete')} className={cn(BUTTON_CLASS, 'hover:!text-red-600')}>
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
};
