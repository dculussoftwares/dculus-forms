import React, { useId, useState } from 'react';
import { gql } from '@apollo/client';
import type { TypedDocumentNode } from '@apollo/client';
import { useMutation } from '@apollo/client/react';
import { useNavigate } from 'react-router';
import { Mail, Pencil, Zap } from 'lucide-react';
import { Button, Input, Label, Textarea, toastError } from '@dculus/ui';
import { findFieldByReference, plainTextToEmailHtml } from '@dculus/utils';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { useTranslation } from '../../../hooks/useTranslation';
import type {
  AutomationChangeOp,
  AutomationCreateOp,
  AutomationSummaryAction,
  ProposalCardProps,
} from '../../../lib/aiAgentTypes';
import {
  DELETE_AUTOMATION,
  GET_FORM_AUTOMATIONS,
  PUBLISH_AUTOMATION,
  SAVE_AUTOMATION_DRAFT,
  SET_AUTOMATION_STATUS,
  UPDATE_AUTOMATION,
} from '../../../graphql/automations';
import { trackProposalResolved } from '../../../lib/aiProposalAnalytics';
import ProposalFrame from './ProposalFrame';

// The existing createAutomation mutation, selecting the draft revision the follow-up save needs.
export const CREATE_AUTOMATION_FOR_PROPOSAL: TypedDocumentNode<any, any> = gql`
  mutation CreateAutomationForProposal($formId: ID!, $name: String!, $triggerType: String!) {
    createAutomation(formId: $formId, name: $name, triggerType: $triggerType) {
      id
      draftRevision
    }
  }
`;

type EmailText = { subject: string; message: string };
type EmailSummary = Extract<AutomationSummaryAction, { type: 'email' }>;
type Translate = (key: string, options?: { values?: Record<string, string | number> }) => string;

const isEmail = (action: AutomationSummaryAction): action is EmailSummary => action.type === 'email';
const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function describeTrigger(op: AutomationCreateOp, t: Translate): string {
  const { trigger } = op.summary;
  if (trigger.kind === 'submission') return t('trigger.submission');
  const when =
    trigger.frequency === 'weekly' ? t('trigger.weekly', { values: { day: t(`days.${trigger.dayOfWeek ?? 'monday'}`) } })
    : trigger.frequency === 'monthly' ? t('trigger.monthly', { values: { day: trigger.dayOfMonth ?? 1 } })
    : t('trigger.daily');
  return t('trigger.schedule', { values: { when, time: trigger.time, timezone: trigger.timezone } });
}

/** When it runs: trigger, conditions and wait, one line each. */
function describeWhen(op: AutomationCreateOp, t: Translate): string[] {
  const { summary } = op;
  const lines = [describeTrigger(op, t)];
  if (summary.conditions.length > 0) {
    const terms = summary.conditions.map((term) => t(`operators.${term.operator}`, { values: { field: term.fieldLabel, value: term.value ?? '' } }));
    lines.push(`${t('conditions')}: ${terms.join(` ${t(summary.combinator === 'any' ? 'or' : 'and')} `)}`);
  }
  if (summary.wait) lines.push(t('wait', { values: { amount: summary.wait.amount, unit: t(`units.${summary.wait.unit}`) } }));
  return lines;
}

/**
 * A new automation the AI drafted. The owner reads (and can edit) the email here, then turns it on
 * or keeps it as a draft. Everything goes through the automation mutations, so the server's checks
 * (owner-only delivery, valid steps) stay the final gate. A spreadsheet step needs an account that
 * is chosen in the editor, so those are always saved as a draft and opened there.
 */
const CreateCard: React.FC<ProposalCardProps<AutomationCreateOp> & { formId: string }> = ({ op, formId, result, onResult, disabled }) => {
  const { t } = useTranslation('aiAutomationProposal');
  const idPrefix = useId();
  const navigate = useNavigate();
  const pages = useFormBuilderStore((state) => state.pages);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [emails, setEmails] = useState<EmailText[]>(() =>
    op.summary.actions.filter(isEmail).map((action) => ({ subject: action.subject, message: action.message ?? '' }))
  );

  // errorPolicy 'none': the client default resolves failed mutations, which would report success
  const throwing = { errorPolicy: 'none' as const };
  const refetch = { ...throwing, refetchQueries: [{ query: GET_FORM_AUTOMATIONS, variables: { formId } }] };
  const [createAutomation] = useMutation(CREATE_AUTOMATION_FOR_PROPOSAL, throwing);
  const [saveDraft] = useMutation(SAVE_AUTOMATION_DRAFT, refetch);
  const [publish] = useMutation(PUBLISH_AUTOMATION, refetch);
  const [setStatus] = useMutation(SET_AUTOMATION_STATUS, refetch);
  const [deleteAutomation] = useMutation(DELETE_AUTOMATION, refetch);

  const needsAccount = op.summary.actions.some((action) => action.type === 'google-sheets' || action.type === 'microsoft-sheets');
  const open = (id: string) => navigate(`/dashboard/form/${formId}/builder/automations/${id}`);

  const fields = pages.flatMap((page) => page.fields ?? []) as Array<{ id: string; label?: string }>;
  const exampleLabel = fields.find((field) => field.label?.trim())?.label;

  /** The proposed steps with the emails as edited here; null when a {{placeholder}} matches no question. */
  const graphToSave = (): AutomationCreateOp['graph'] | null => {
    const originals = op.summary.actions.filter(isEmail);
    let emailIndex = -1;
    let unknown: string | null = null;
    const nodes = op.graph.nodes.map((node) => {
      if (node.data?.actionType !== 'email') return node;
      emailIndex += 1;
      const text = emails[emailIndex];
      const original = originals[emailIndex];
      if (!text || !original || (text.subject === original.subject && text.message === original.message)) return node;
      const resolve = (reference: string) => {
        // Same matching as the server, which accepted the AI's text
        const field = findFieldByReference(fields, reference);
        return field && { id: field.id, label: field.label ?? field.id };
      };
      const body = plainTextToEmailHtml(text.message, op.triggerType === 'schedule' ? null : resolve);
      if ('error' in body) {
        unknown ??= body.error === 'unknownField' ? body.reference : '';
        return node;
      }
      return { ...node, data: { ...node.data, config: { ...node.data.config, subject: text.subject.trim(), message: body.html } } };
    });
    if (unknown !== null) {
      toastError(t('placeholderTitle'), unknown ? t('placeholderUnknown', { values: { name: unknown } }) : t('placeholderSchedule'));
      return null;
    }
    return { ...op.graph, nodes };
  };

  const create = async (turnOn: boolean) => {
    if (emails.some((email) => !email.subject.trim() || !email.message.trim())) {
      toastError(t('failedTitle'), t('emailEmpty'));
      return;
    }
    const graph = graphToSave();
    if (!graph) return;
    setBusy(true);
    let id: string | null = null;
    let saved = false;
    try {
      const { data } = await createAutomation({ variables: { formId, name: op.name, triggerType: op.triggerType } });
      id = data?.createAutomation?.id ?? null;
      if (!id) throw new Error(t('failedNoId'));
      const draft = await saveDraft({
        variables: {
          id,
          graph,
          ...(op.triggerConfig ? { triggerConfig: op.triggerConfig } : {}),
          baseRevision: data.createAutomation.draftRevision ?? 0,
        },
      });
      saved = true;
      if (turnOn) {
        await publish({
          variables: { id, baseRevision: draft.data?.saveAutomationDraft?.automation?.draftRevision ?? 0, activate: true },
        });
      }
      setEditing(false);
      trackProposalResolved('automation_create', 'accepted', 1);
      onResult(turnOn ? 'applied' : 'draft', id);
      if (needsAccount) open(id);
    } catch (error) {
      if (id && saved) {
        // The steps are safe in a draft; only turning it on failed
        onResult('draft', id);
        toastError(t('turnOnFailedTitle'), errorText(error));
      } else {
        // Don't leave an empty automation behind when the proposed steps could not be saved
        if (id) await deleteAutomation({ variables: { id } }).catch(() => undefined);
        toastError(t('failedTitle'), errorText(error));
      }
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async (id: string) => {
    setBusy(true);
    try {
      await setStatus({ variables: { id, status: 'PAUSED' } });
      onResult('undone', id);
    } catch (error) {
      toastError(t('changeFailedTitle'), errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const dismiss = () => {
    trackProposalResolved('automation_create', 'dismissed', 1);
    onResult('dismissed');
  };

  const edit = (index: number, change: Partial<EmailText>) =>
    setEmails((current) => current.map((email, at) => (at === index ? { ...email, ...change } : email)));

  const createdId = result?.resultId;
  const statusKey = { applied: 'statusOn', draft: 'statusDraft', undone: 'statusOff', dismissed: 'statusDismissed' } as const;
  const blocked = disabled || busy;
  let emailIndex = -1;

  return (
    <ProposalFrame
      icon={emails.length > 0 ? Mail : Zap}
      title={op.name}
      testId="ai-card-automation"
      status={result && { done: result.outcome === 'applied', label: t(statusKey[result.outcome]) }}
      actions={
        result ? (
          createdId && (
            <>
              {result.outcome === 'applied' && (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => turnOff(createdId)}>{t('turnOff')}</Button>
              )}
              <Button size="sm" variant="outline" onClick={() => open(createdId)} data-testid="ai-card-open">{t('open')}</Button>
            </>
          )
        ) : (
          <>
            <Button size="sm" variant="ghost" disabled={blocked} onClick={dismiss}>{t('dismiss')}</Button>
            {needsAccount ? (
              <Button size="sm" disabled={blocked} onClick={() => create(false)} data-testid="ai-card-confirm">{t('chooseAccount')}</Button>
            ) : (
              <>
                <Button size="sm" variant="outline" disabled={blocked} onClick={() => create(false)} data-testid="ai-card-draft">{t('saveDraft')}</Button>
                <Button size="sm" disabled={blocked} onClick={() => create(true)} data-testid="ai-card-confirm">{t('turnOn')}</Button>
              </>
            )}
          </>
        )
      }
    >
      {describeWhen(op, t).map((line) => <p key={line} className="break-words">{line}</p>)}
      {op.summary.actions.map((action, index) => {
        if (action.type === 'webhook') return <p key={index} className="break-all">{t('actions.webhook')}: {action.url}</p>;
        if (action.type !== 'email') {
          return <p key={index}>{t(`actions.${action.type}`)}{action.fileName ? ` (${action.fileName})` : ''}</p>;
        }
        emailIndex += 1;
        const at = emailIndex;
        const email = emails[at];
        const to = [action.recipients, action.recipientFieldLabel ? t('actions.fromField', { values: { field: action.recipientFieldLabel } }) : null]
          .filter(Boolean)
          .join(', ');
        return (
          <div key={index} className="space-y-1.5 rounded-lg border border-border bg-background p-2.5" data-testid="ai-card-email">
            <p className="break-words"><span className="font-medium text-foreground">{t('email.to')}</span> {to}</p>
            {/* Once created, the real text is in the editor: the owner may have changed it since */}
            {result && result.outcome !== 'dismissed' ? null : editing && !result ? (
              <>
                <div className="space-y-1">
                  <Label htmlFor={`${idPrefix}-subject-${at}`} className="text-xs">{t('email.subject')}</Label>
                  <Input id={`${idPrefix}-subject-${at}`} value={email.subject} maxLength={200} onChange={(event) => edit(at, { subject: event.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`${idPrefix}-message-${at}`} className="text-xs">{t('email.message')}</Label>
                  <Textarea id={`${idPrefix}-message-${at}`} rows={7} value={email.message} onChange={(event) => edit(at, { message: event.target.value })} />
                </div>
                {op.triggerType !== 'schedule' && exampleLabel && (
                  <p>{t('email.placeholderHint', { values: { example: `{{${exampleLabel}}}` } })}</p>
                )}
              </>
            ) : (
              <>
                <p className="break-words"><span className="font-medium text-foreground">{t('email.subject')}</span> {email.subject}</p>
                {email.message && <p className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-foreground">{email.message}</p>}
              </>
            )}
          </div>
        );
      })}
      {emails.length > 0 && !result && (
        <Button size="sm" variant="ghost" className="-ml-2 gap-1.5" disabled={blocked} onClick={() => setEditing((value) => !value)} data-testid="ai-card-edit">
          <Pencil className="h-3.5 w-3.5" />
          {t(editing ? 'email.doneEditing' : 'email.edit')}
        </Button>
      )}
      {!result && <p>{t(needsAccount ? 'accountNotice' : 'turnOnNotice')}</p>}
    </ProposalFrame>
  );
};

/** Renaming, pausing, turning on or deleting an automation that exists. */
const ChangeCard: React.FC<ProposalCardProps<AutomationChangeOp> & { formId: string }> = ({ op, formId, result, onResult, disabled }) => {
  const { t } = useTranslation('aiAutomationProposal');
  const [busy, setBusy] = useState(false);
  const refetch = { errorPolicy: 'none' as const, refetchQueries: [{ query: GET_FORM_AUTOMATIONS, variables: { formId } }] };
  const [deleteAutomation] = useMutation(DELETE_AUTOMATION, refetch);
  const [updateAutomation] = useMutation(UPDATE_AUTOMATION, refetch);
  const [setStatus] = useMutation(SET_AUTOMATION_STATUS, refetch);
  const isDelete = op.type === 'PROPOSE_DELETE_AUTOMATION';
  const metric = isDelete ? 'automation_delete' : 'automation_update';

  const confirm = async () => {
    setBusy(true);
    let renamed = false;
    try {
      if (isDelete) {
        await deleteAutomation({ variables: { id: op.automationId } });
      } else {
        const { name, enabled } = op.updates;
        if (name !== undefined) {
          await updateAutomation({ variables: { id: op.automationId, name } });
          renamed = true;
        }
        if (enabled !== undefined) await setStatus({ variables: { id: op.automationId, status: enabled ? 'ACTIVE' : 'PAUSED' } });
      }
      trackProposalResolved(metric, 'accepted', 1);
      onResult('applied');
    } catch (error) {
      toastError(t(renamed ? 'renamedOnlyTitle' : 'changeFailedTitle'), errorText(error));
    } finally {
      setBusy(false);
    }
  };
  const dismiss = () => {
    trackProposalResolved(metric, 'dismissed', 1);
    onResult('dismissed');
  };

  return (
    <ProposalFrame
      icon={Zap}
      tone={isDelete ? 'danger' : 'default'}
      title={t(isDelete ? 'deleteTitle' : 'updateTitle', { values: { name: op.name } })}
      testId="ai-card-automation-change"
      status={result && { done: result.outcome === 'applied', label: t(result.outcome === 'applied' ? 'statusDone' : 'statusDismissed') }}
      actions={!result && (
        <>
          <Button size="sm" variant="outline" disabled={disabled || busy} onClick={dismiss}>{t('dismiss')}</Button>
          <Button size="sm" variant={isDelete ? 'destructive' : 'default'} disabled={disabled || busy} onClick={confirm} data-testid="ai-card-confirm">
            {t(isDelete ? 'confirmDelete' : 'apply')}
          </Button>
        </>
      )}
    >
      {isDelete ? <p>{t('deleteNotice')}</p> : (
        <>
          {op.updates.name !== undefined && <p>{t('renameTo', { values: { name: op.updates.name } })}</p>}
          {op.updates.enabled !== undefined && <p>{t(op.updates.enabled ? 'willTurnOn' : 'willPause')}</p>}
        </>
      )}
    </ProposalFrame>
  );
};

const AutomationProposalCard: React.FC<ProposalCardProps<AutomationCreateOp | AutomationChangeOp> & { formId: string }> = ({ op, ...props }) =>
  op.type === 'PROPOSE_CREATE_AUTOMATION' ? <CreateCard op={op} {...props} /> : <ChangeCard op={op} {...props} />;

export default AutomationProposalCard;
