// apps/form-app/src/components/form-builder/tool-parts/ConditionChangeCard.tsx
import React, { useMemo } from 'react';
import { Button, toastError } from '@dculus/ui';
import type { ConditionalRule } from '@dculus/types';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { proposalsForForm } from '../../../store/proposalsForForm';
import { useTranslation } from '../../../hooks/useTranslation';
import { getApiBaseUrl } from '../../../lib/config';
import type { ConditionChangeProposal } from '../../../store/types/store.types';
import { trackProposalResolved } from '../../../lib/aiProposalAnalytics';
import { buildLogicIndex } from '../conditions/logicVisuals';
import { buildRuleSentence } from '../conditions/ruleSentence';

/**
 * Confirmation card for AI changes to EXISTING conditional logic rules (disable, enable,
 * delete, replace). The AI only proposes; the rule changes in the Y.js document when the user
 * confirms here. Rules are shown as the same sentence the Logic tab uses, read from the live
 * store, so the user sees the rule as it is now rather than the AI's description of it.
 */
const ConditionChangeCard: React.FC = () => {
  const { t } = useTranslation('aiEditDrawer');
  const { t: tConditions } = useTranslation('conditions');
  const store = useFormBuilderStore();
  const { conditions, pages, isConnected, formId } = store;
  const proposals = proposalsForForm(store.pendingConditionChanges, formId);
  const index = useMemo(() => buildLogicIndex(pages), [pages]);

  if (proposals.length === 0) return null;

  const sentence = (rule: ConditionalRule) => buildRuleSentence(rule, index, tConditions);
  const findRule = (ruleId: string) => conditions.find((rule) => rule.id === ruleId);

  const apply = (proposal: ConditionChangeProposal): boolean => {
    if (proposal.action === 'disable') return store.setConditionEnabled(proposal.ruleId, false);
    if (proposal.action === 'enable') return store.setConditionEnabled(proposal.ruleId, true);
    if (proposal.action === 'delete') return store.removeCondition(proposal.ruleId);
    return proposal.rule ? store.updateCondition(proposal.ruleId, proposal.rule) : false;
  };

  const handleConfirm = (proposal: ConditionChangeProposal) => {
    if (!findRule(proposal.ruleId)) return;
    if (!apply(proposal)) {
      // Collaboration not ready: nothing was written, so keep the proposal for a retry
      toastError(t('conditionChange.failedTitle'), t('conditionChange.failedOffline'));
      return;
    }
    store.acceptConditionChange(proposal.id);
    trackProposalResolved('condition_change', 'accepted', 1);

    // Real mutation happened — refresh the AI's cached schema (fire-and-forget).
    if (formId) {
      fetch(`${getApiBaseUrl()}/api/ai/invalidate-schema`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ formId }),
      }).catch(() => { /* ignore */ });
    }
  };

  const handleDismiss = (proposal: ConditionChangeProposal) => {
    store.dismissConditionChange(proposal.id);
    trackProposalResolved('condition_change', 'dismissed', 1);
  };

  return (
    <div
      className="mt-2 rounded-lg border border-violet-200 bg-violet-50 p-3 text-sm dark:border-violet-800 dark:bg-violet-950/30"
      data-testid="condition-change-card"
    >
      <p className="mb-2 font-medium text-violet-900 dark:text-violet-100">{t('conditionChange.title')}</p>
      <div className="space-y-2">
        {proposals.map((proposal) => {
          const current = findRule(proposal.ruleId);
          return (
            <div
              key={proposal.id}
              className="rounded border border-violet-100 bg-white p-2 dark:border-violet-900 dark:bg-background"
              data-testid={`condition-change-${proposal.id}`}
            >
              <p className="text-xs font-medium text-violet-950 dark:text-violet-100">
                {t(`conditionChange.${proposal.action}Title`)}
              </p>
              {current ? (
                <>
                  <p className="mt-1 text-xs text-violet-900 dark:text-violet-200">
                    <span className="font-medium">{t(proposal.action === 'replace' ? 'conditionChange.before' : 'conditionChange.rule')}</span>{' '}
                    {sentence(current)}
                  </p>
                  {proposal.action === 'replace' && proposal.rule && (
                    <p className="mt-1 text-xs text-violet-900 dark:text-violet-200">
                      <span className="font-medium">{t('conditionChange.after')}</span> {sentence(proposal.rule)}
                    </p>
                  )}
                </>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground" data-testid={`condition-change-missing-${proposal.id}`}>
                  {t('conditionChange.ruleGone')}
                </p>
              )}
              {proposal.rationale && (
                <p className="mt-1 text-xs text-violet-700 dark:text-violet-300">
                  <span className="font-medium">{t('conditionChange.rationale')}</span> {proposal.rationale}
                </p>
              )}
              <div className="mt-2 flex justify-end gap-1">
                <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => handleDismiss(proposal)}>
                  {t('conditionChange.dismiss')}
                </Button>
                <Button
                  size="sm"
                  className="h-6 px-2 text-xs"
                  disabled={!current || !isConnected}
                  title={!isConnected ? t('conditionChange.failedOffline') : undefined}
                  onClick={() => handleConfirm(proposal)}
                  data-testid={`condition-change-confirm-${proposal.id}`}
                >
                  {t(`conditionChange.confirm.${proposal.action}`)}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default ConditionChangeCard;
