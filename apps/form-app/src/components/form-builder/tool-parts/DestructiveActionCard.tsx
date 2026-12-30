import React, { useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button, toastError } from '@dculus/ui';
import { FieldType, resolveLabelForDisplay } from '@dculus/types';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { useTranslation } from '../../../hooks/useTranslation';
import { invalidateAISchema } from '../../../lib/aiChatApi';
import { AI_TYPE_MAP } from '../../../lib/applyAIOp';
import type { DestructiveOp, ProposalCardProps } from '../../../lib/aiAgentTypes';
import { trackProposalResolved, type AIProposalType } from '../../../lib/aiProposalAnalytics';
import { buildLogicIndex } from '../conditions/logicVisuals';
import { buildRuleSentence } from '../conditions/ruleSentence';
import ProposalFrame from './ProposalFrame';

/** Analytics shape: fixed type enum + how many items the proposal touches. */
const METRICS: Record<DestructiveOp['type'], AIProposalType> = {
  PROPOSE_DELETE_FIELDS: 'delete_fields',
  PROPOSE_DELETE_PAGE: 'delete_page',
  PROPOSE_FIELD_TYPE_CHANGE: 'field_type_change',
  PROPOSE_DELETE_CONDITION_RULE: 'condition_change',
};

/**
 * Confirmation for edits that lose something: deleting fields, a page or a rule, and changing a
 * field's type. Nothing happens until the user confirms here.
 */
const DestructiveActionCard: React.FC<ProposalCardProps<DestructiveOp>> = ({ op, result, onResult, disabled }) => {
  const { t } = useTranslation('aiEditDrawer');
  const { t: tConditions } = useTranslation('conditions');
  const store = useFormBuilderStore();
  const { pages, conditions, formId, isConnected } = store;
  // The AI proposes raw labels; owners read recall tokens as "Thanks [Full name]!"
  const show = useMemo(() => (label: string) => resolveLabelForDisplay(label, { pages }), [pages]);

  const pageOf = (fieldId: string) => pages.find((page) => page.fields?.some((field) => field.id === fieldId));
  const rule = op.type === 'PROPOSE_DELETE_CONDITION_RULE' ? conditions.find((item) => item.id === op.ruleId) : undefined;
  const isGone =
    op.type === 'PROPOSE_DELETE_FIELDS' ? !op.fields.some((field) => pageOf(field.fieldId))
    : op.type === 'PROPOSE_DELETE_PAGE' ? !pages.some((page) => page.id === op.pageId)
    : op.type === 'PROPOSE_FIELD_TYPE_CHANGE' ? !pageOf(op.fieldId)
    : !rule;

  // Deleting a page or a grid takes everything in it, so a question that got there after the AI
  // suggested this (an undo, a later edit) must not go without being mentioned
  const livePage = op.type === 'PROPOSE_DELETE_PAGE' ? pages.find((page) => page.id === op.pageId) : undefined;
  const isOutdated = (): boolean => {
    if (op.type === 'PROPOSE_DELETE_PAGE') return (livePage?.fields ?? []).some((field) => !op.fieldIds?.includes(field.id));
    if (op.type !== 'PROPOSE_DELETE_FIELDS') return false;
    const listed = new Set(op.fields.map((field) => field.fieldId));
    return pages.some((page) => page.fields?.some((field) => {
      const { gridId } = field as { gridId?: string };
      return gridId !== undefined && listed.has(gridId) && !listed.has(field.id);
    }));
  };
  const outdated = !result && !isGone && isOutdated();

  /** False when nothing could be written (for example the only page, or no connection). */
  const apply = (): boolean => {
    switch (op.type) {
      case 'PROPOSE_DELETE_FIELDS':
        for (const { fieldId } of op.fields) {
          const page = pageOf(fieldId);
          if (page) store.removeField(page.id, fieldId);
        }
        return true;
      case 'PROPOSE_DELETE_PAGE':
        if (pages.length < 2) return false;
        store.removePage(op.pageId);
        return true;
      case 'PROPOSE_FIELD_TYPE_CHANGE': {
        const page = pageOf(op.fieldId);
        const type = AI_TYPE_MAP[op.newFieldType] as FieldType | undefined;
        if (!page || !type) return false;
        store.convertFieldType(page.id, op.fieldId, type);
        return true;
      }
      default:
        return store.removeCondition(op.ruleId);
    }
  };

  const count = op.type === 'PROPOSE_DELETE_FIELDS' ? op.fields.length : 1;
  const confirm = () => {
    if (!isConnected || !apply()) {
      toastError(t('destructive.failedTitle'), t('destructive.failedMessage'));
      return;
    }
    if (formId) invalidateAISchema(formId);
    trackProposalResolved(METRICS[op.type], 'accepted', count);
    onResult('applied');
  };
  const dismiss = () => {
    trackProposalResolved(METRICS[op.type], 'dismissed', count);
    onResult('dismissed');
  };

  const title =
    op.type === 'PROPOSE_DELETE_FIELDS' ? t(count === 1 ? 'destructive.deleteFieldTitle' : 'destructive.deleteFieldsTitle', { values: { count } })
    : op.type === 'PROPOSE_DELETE_PAGE' ? t('destructive.deletePageTitle', { values: { title: show(op.pageTitle) } })
    : op.type === 'PROPOSE_FIELD_TYPE_CHANGE'
      ? t('destructive.convertTitle', { values: { label: show(op.label), from: t(`fieldType.${op.currentType}`), to: t(`fieldType.${op.newFieldType}`) } })
    : t('destructive.deleteRuleTitle');

  const status = result
    ? { done: result.outcome === 'applied', label: t(result.outcome === 'applied' ? 'card.done' : 'card.dismissed') }
    : isGone ? { done: false, label: t('card.gone') } : null;

  return (
    <ProposalFrame
      icon={AlertTriangle}
      tone="danger"
      title={title}
      status={status}
      testId="ai-card-destructive"
      actions={!status && (
        <>
          <Button size="sm" variant="outline" disabled={disabled} onClick={dismiss}>{t('destructive.cancel')}</Button>
          {!outdated && (
            <Button size="sm" variant="destructive" disabled={disabled} onClick={confirm} data-testid="ai-card-confirm">
              {t(op.type === 'PROPOSE_FIELD_TYPE_CHANGE' ? 'destructive.convert' : 'destructive.confirm')}
            </Button>
          )}
        </>
      )}
    >
      {op.type === 'PROPOSE_DELETE_FIELDS' && (
        <ul className="space-y-0.5">
          {op.fields.map((field) => (
            <li key={field.fieldId} className="break-words">
              {field.kind === 'grid'
                ? t('destructive.gridBlock', { values: { count: field.columns ?? 2 } })
                : field.kind === 'richtext'
                  ? t('destructive.richTextBlock', { values: { text: show(field.label) } })
                  : <><span className="font-medium text-foreground">{show(field.label)}</span>{' · '}{t('destructive.responsesAffected', { values: { count: field.responseCount } })}</>}
            </li>
          ))}
        </ul>
      )}
      {op.type === 'PROPOSE_DELETE_PAGE' && !outdated && <p>{t('destructive.deletePageDetail', { values: { fields: livePage?.fields?.length ?? op.fieldCount, responses: op.responseCount } })}</p>}
      {op.type === 'PROPOSE_FIELD_TYPE_CHANGE' && <p>{t('destructive.convertDetail', { values: { count: op.responseCount } })}</p>}
      {op.type === 'PROPOSE_DELETE_CONDITION_RULE' && <p>{rule ? buildRuleSentence(rule, buildLogicIndex(pages), tConditions) : show(op.ruleSummary)}</p>}
      {outdated && <p className="text-foreground">{t('destructive.outdated')}</p>}
    </ProposalFrame>
  );
};

export default DestructiveActionCard;
