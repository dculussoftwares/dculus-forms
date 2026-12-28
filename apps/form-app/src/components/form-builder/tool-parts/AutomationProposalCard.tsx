// apps/form-app/src/components/form-builder/tool-parts/AutomationProposalCard.tsx
import React, { useState } from 'react';
import { gql } from '@apollo/client';
import type { TypedDocumentNode } from '@apollo/client';
import { useMutation } from '@apollo/client/react';
import { useNavigate } from 'react-router';
import { Button, toastSuccess, toastError } from '@dculus/ui';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { proposalsForForm } from '../../../store/proposalsForForm';
import { useTranslation } from '@/hooks';
import type { AutomationCreateProposal, AutomationProposal } from '@/store/types/store.types.ts';
import {
  DELETE_AUTOMATION,
  GET_FORM_AUTOMATIONS,
  SAVE_AUTOMATION_DRAFT,
  SET_AUTOMATION_STATUS,
  UPDATE_AUTOMATION,
} from '../../../graphql/automations';
import { trackProposalResolved, type AIProposalType } from '../../../lib/aiProposalAnalytics';

// The existing createAutomation mutation, selecting the draft revision the follow-up save needs.
export const CREATE_AUTOMATION_FOR_PROPOSAL: TypedDocumentNode<any, any> = gql`
  mutation CreateAutomationForProposal($formId: ID!, $name: String!, $triggerType: String!) {
    createAutomation(formId: $formId, name: $name, triggerType: $triggerType) {
      id
      draftRevision
    }
  }
`;

const PROPOSAL_TYPE: Record<AutomationProposal['kind'], AIProposalType> = {
  create: 'automation_create',
  update: 'automation_update',
  delete: 'automation_delete',
};

/**
 * Confirmation card for AI automation proposals. Accepting a new automation creates the automation as a DRAFT
 * (createAutomation, then saveAutomationDraft with the proposed graph). Nothing runs until the
 * owner opens it in the automation editor and publishes it; the server enforces access on both
 * mutations and OWNER on publishing anything that delivers data off-platform. Changes to an
 * existing automation (rename, pause, turn on, delete) apply on Accept under the same checks.
 */
const AutomationProposalCard: React.FC<{ formId: string }> = ({ formId }) => {
  const { t } = useTranslation('aiAutomationProposal');
  const { pendingAutomationProposals, resolveAutomationProposal } = useFormBuilderStore();
  const proposals = proposalsForForm(pendingAutomationProposals, formId);
  const navigate = useNavigate();
  const [busyId, setBusyId] = useState<string | null>(null);
  // proposal id -> created automation id, so the card can offer "Open in editor" after creating
  const [created, setCreated] = useState<Record<string, string>>({});

  // errorPolicy 'none': the client default resolves failed mutations, which would report success
  const throwing = { errorPolicy: 'none' as const };
  const refetch = { ...throwing, refetchQueries: [{ query: GET_FORM_AUTOMATIONS, variables: { formId } }] };
  const [createAutomation] = useMutation(CREATE_AUTOMATION_FOR_PROPOSAL, throwing);
  const [saveDraft] = useMutation(SAVE_AUTOMATION_DRAFT, refetch);
  const [deleteAutomation] = useMutation(DELETE_AUTOMATION, refetch);
  const [updateAutomation] = useMutation(UPDATE_AUTOMATION, refetch);
  const [setStatus] = useMutation(SET_AUTOMATION_STATUS, refetch);

  if (proposals.length === 0) return null;

  const editorPath = (automationId: string) => `/dashboard/form/${formId}/builder/automations/${automationId}`;

  const handleCreate = async (proposal: AutomationCreateProposal) => {
    setBusyId(proposal.id);
    let automationId: string | null = null;
    try {
      const { data } = await createAutomation({
        variables: { formId, name: proposal.name, triggerType: proposal.triggerType },
      });
      automationId = data?.createAutomation?.id ?? null;
      if (!automationId) throw new Error(t('failedNoId'));
      await saveDraft({
        variables: {
          id: automationId,
          graph: proposal.graph,
          ...(proposal.triggerConfig ? { triggerConfig: proposal.triggerConfig } : {}),
          baseRevision: data.createAutomation.draftRevision ?? 0,
        },
      });
      setCreated((prev) => ({ ...prev, [proposal.id]: automationId as string }));
      trackProposalResolved('automation_create', 'accepted', 1);
      toastSuccess(t('createdTitle'), t('createdMessage', { values: { name: proposal.name } }));
    } catch (err) {
      // Don't leave an empty automation behind when the proposed steps could not be saved.
      if (automationId) {
        await deleteAutomation({ variables: { id: automationId } }).catch(() => undefined);
      }
      toastError(t('failedTitle'), err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleChange = async (proposal: Exclude<AutomationProposal, AutomationCreateProposal>) => {
    setBusyId(proposal.id);
    const id = proposal.automationId;
    let renamed = false;
    try {
      if (proposal.kind === 'delete') {
        await deleteAutomation({ variables: { id } });
      } else {
        const { name, enabled } = proposal.updates;
        if (name !== undefined) {
          await updateAutomation({ variables: { id, name } });
          renamed = true;
        }
        if (enabled !== undefined) await setStatus({ variables: { id, status: enabled ? 'ACTIVE' : 'PAUSED' } });
      }
      resolveAutomationProposal(proposal.id);
      trackProposalResolved(PROPOSAL_TYPE[proposal.kind], 'accepted', 1);
      toastSuccess(t(proposal.kind === 'delete' ? 'deletedTitle' : 'updatedTitle'), proposal.name);
    } catch (err) {
      toastError(t(renamed ? 'renamedOnlyTitle' : 'changeFailedTitle'), err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirm = (proposal: AutomationProposal) =>
    proposal.kind === 'create' ? handleCreate(proposal) : handleChange(proposal);

  const handleDismiss = (proposal: AutomationProposal) => {
    resolveAutomationProposal(proposal.id);
    trackProposalResolved(PROPOSAL_TYPE[proposal.kind], 'dismissed', 1);
  };

  const handleOpen = (proposal: AutomationProposal, automationId: string) => {
    resolveAutomationProposal(proposal.id);
    navigate(editorPath(automationId));
  };

  const describeTrigger = (proposal: AutomationCreateProposal): string => {
    const trigger = proposal.summary.trigger;
    if (trigger.kind === 'submission') return t('trigger.submission');
    const when =
      trigger.frequency === 'weekly'
        ? t('trigger.weekly', { values: { day: t(`days.${trigger.dayOfWeek ?? 'monday'}`) } })
        : trigger.frequency === 'monthly'
        ? t('trigger.monthly', { values: { day: trigger.dayOfMonth ?? 1 } })
        : t('trigger.daily');
    return t('trigger.schedule', { values: { when, time: trigger.time, timezone: trigger.timezone } });
  };

  const describeSteps = (proposal: AutomationCreateProposal): string[] => {
    const { summary } = proposal;
    const lines: string[] = [describeTrigger(proposal)];
    if (summary.conditions.length > 0) {
      const terms = summary.conditions.map((term) =>
        t(`operators.${term.operator}`, { values: { field: term.fieldLabel, value: term.value ?? '' } })
      );
      lines.push(`${t('conditions')}: ${terms.join(summary.combinator === 'any' ? ` ${t('or')} ` : ` ${t('and')} `)}`);
    }
    if (summary.wait) {
      lines.push(t('wait', { values: { amount: summary.wait.amount, unit: t(`units.${summary.wait.unit}`) } }));
    }
    for (const action of summary.actions) {
      if (action.type === 'webhook') {
        lines.push(`${t('actions.webhook')}: ${action.url}`);
      } else if (action.type !== 'email') {
        const file = action.fileName ? `${t('actions.fileName')}: ${action.fileName}, ` : '';
        lines.push(`${t(`actions.${action.type}`)} (${file}${t('actions.chooseAccount')})`);
      } else {
        const to = [action.recipients, action.recipientFieldLabel ? t('actions.fromField', { values: { field: action.recipientFieldLabel } }) : null]
          .filter(Boolean)
          .join(', ');
        lines.push(`${t('actions.email', { values: { to } })} (${t('actions.subject')}: ${action.subject})`);
      }
    }
    return lines;
  };

  const describeChange = (proposal: Exclude<AutomationProposal, AutomationCreateProposal>): string[] => {
    if (proposal.kind === 'delete') return [t('deleteNotice')];
    const { name, enabled } = proposal.updates;
    return [
      ...(name !== undefined ? [t('renameTo', { values: { name } })] : []),
      ...(enabled !== undefined ? [t(enabled ? 'willTurnOn' : 'willPause')] : []),
    ];
  };

  const renderLines = (proposal: AutomationProposal) => {
    const lines = proposal.kind === 'create' ? describeSteps(proposal) : describeChange(proposal);
    return (
      <ul className="mt-1 space-y-0.5 text-xs text-violet-800">
        {lines.map((line, i) => (
          <li key={i} className="break-words">• {line}</li>
        ))}
      </ul>
    );
  };

  return (
    <div className="mt-2 rounded-lg border border-violet-200 bg-violet-50 p-3 text-sm" data-testid="automation-proposal-card">
      <p className="mb-2 font-medium text-violet-800">{t('title')}</p>
      <div className="space-y-2">
        {proposals.map((proposal) => {
          const automationId = created[proposal.id];
          return (
            <div key={proposal.id} className="rounded border border-violet-100 bg-white p-2" data-testid={`automation-proposal-${proposal.id}`}>
              <p className="text-xs font-medium text-violet-950">{t(`${proposal.kind}Title`, { values: { name: proposal.name } })}</p>
              {renderLines(proposal)}
              {proposal.rationale && (
                <p className="mt-1 text-xs text-violet-700">
                  <span className="font-medium">{t('rationaleUnverified')}</span> {proposal.rationale}
                </p>
              )}
              {proposal.kind === 'create' && (
                <p className="mt-1 text-xs text-muted-foreground">{automationId ? t('createdHint') : t('draftNotice')}</p>
              )}
              <div className="mt-2 flex justify-end gap-1">
                {automationId ? (
                  <>
                    <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => resolveAutomationProposal(proposal.id)}>
                      {t('close')}
                    </Button>
                    <Button
                      size="sm"
                      className="h-6 px-2 text-xs"
                      onClick={() => handleOpen(proposal, automationId)}
                      data-testid={`automation-proposal-open-${proposal.id}`}
                    >
                      {t('openEditor')}
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-6 px-2 text-xs"
                      disabled={busyId === proposal.id}
                      onClick={() => handleDismiss(proposal)}
                    >
                      {t('dismiss')}
                    </Button>
                    <Button
                      size="sm"
                      className="h-6 px-2 text-xs"
                      disabled={busyId === proposal.id}
                      onClick={() => handleConfirm(proposal)}
                      data-testid={`automation-proposal-confirm-${proposal.id}`}
                    >
                      {t(proposal.kind === 'create' ? 'confirm' : proposal.kind === 'delete' ? 'confirmDelete' : 'apply')}
                    </Button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default AutomationProposalCard;
