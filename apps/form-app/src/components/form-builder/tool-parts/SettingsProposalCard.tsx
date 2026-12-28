// apps/form-app/src/components/form-builder/tool-parts/SettingsProposalCard.tsx
import React, { useState } from 'react';
import { useMutation } from '@apollo/client/react';
import { Settings2 } from 'lucide-react';
import { Button, toastError, toastSuccess } from '@dculus/ui';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { proposalsForForm } from '../../../store/proposalsForForm';
import { useTranslation } from '../../../hooks/useTranslation';
import type { AISettingChange, RecordProposal } from '../../../store/types/store.types';
import { UPDATE_FORM } from '../../../graphql/mutations';
import { parseTimeWindowInstant } from '../../../lib/timeWindowDateTime';
import { trackProposalResolved } from '../../../lib/aiProposalAnalytics';

type SettingsProposal = Extract<RecordProposal, { kind: 'settings' }>;
type Translate = (key: string, options?: { values?: Record<string, string | number> }) => string;

const BOOLEAN_SETTINGS = new Set(['requireSignIn', 'saveProgress', 'botProtection', 'quizEnabled', 'quizShowScore', 'quizShowCorrectAnswers']);
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** One readable line per proposed change; unknown settings are not shown. */
export function describeSettingChange(change: AISettingChange, t: Translate): string | null {
  const { setting, value } = change;
  if (BOOLEAN_SETTINGS.has(setting)) {
    if (typeof value !== 'boolean') return null;
    return t(`settings.items.${setting}.${value ? 'on' : 'off'}`);
  }
  if (setting === 'maxResponses') {
    return typeof value === 'number'
      ? t('settings.items.maxResponses.on', { values: { count: value } })
      : t('settings.items.maxResponses.off');
  }
  if (setting === 'openAt' || setting === 'closeAt') {
    if (typeof value !== 'string') return t(`settings.items.${setting}.off`);
    const instant = parseTimeWindowInstant(value);
    if (isNaN(instant.getTime())) return null;
    const date = DATE_ONLY.test(value) ? instant.toLocaleDateString() : instant.toLocaleString();
    return t(`settings.items.${setting}.on`, { values: { date } });
  }
  if (setting === 'quizPassPercent' && typeof value === 'number') {
    return t('settings.items.quizPassPercent', { values: { percent: value } });
  }
  return null;
}

/**
 * Confirmation card for AI form settings proposals. Accept calls updateForm, the mutation the
 * settings page uses; the server merges the keys over the stored settings and keeps its own
 * checks (edit access, owner-only sign-in changes, quiz validation) as the final gate.
 */
const SettingsProposalCard: React.FC = () => {
  const { t } = useTranslation('aiRecordProposals');
  const store = useFormBuilderStore();
  const { pendingRecordProposals, resolveRecordProposal, formId } = store;
  const [busyId, setBusyId] = useState<string | null>(null);
  // errorPolicy 'none': the client default resolves failed mutations, which would report success
  const [updateForm] = useMutation(UPDATE_FORM, { errorPolicy: 'none' });

  const proposals = proposalsForForm(pendingRecordProposals, formId).filter(
    (proposal): proposal is SettingsProposal => proposal.kind === 'settings'
  );
  if (proposals.length === 0) return null;

  const handleConfirm = async (proposal: SettingsProposal) => {
    if (!formId) return;
    setBusyId(proposal.id);
    try {
      await updateForm({ variables: { id: formId, input: { settings: proposal.settings } } });
      resolveRecordProposal(proposal.id);
      trackProposalResolved('settings_change', 'accepted', proposal.changes.length);
      toastSuccess(t('settings.appliedTitle'), t('settings.applied'));
    } catch (error) {
      toastError(t('settings.failedTitle'), error instanceof Error ? error.message : String(error));
    } finally {
      setBusyId(null);
    }
  };

  const handleDismiss = (proposal: SettingsProposal) => {
    resolveRecordProposal(proposal.id);
    trackProposalResolved('settings_change', 'dismissed', proposal.changes.length);
  };

  return (
    <div className="mt-2 rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm" data-testid="settings-proposal-card">
      <p className="mb-2 flex items-center gap-1.5 font-medium text-indigo-800">
        <Settings2 className="h-4 w-4" />
        {t('settings.cardTitle')}
      </p>
      <div className="space-y-2">
        {proposals.map((proposal) => {
          const lines = proposal.changes
            .map((change) => describeSettingChange(change, t))
            .filter((line): line is string => Boolean(line));
          return (
            <div key={proposal.id} className="rounded border border-indigo-100 bg-white p-2" data-testid={`settings-proposal-${proposal.id}`}>
              <ul className="space-y-0.5 text-xs text-indigo-950">
                {lines.map((line, index) => (
                  <li key={index}>• {line}</li>
                ))}
              </ul>
              {proposal.rationale && (
                <p className="mt-1 text-xs text-indigo-700">
                  <span className="font-medium">{t('rationaleUnverified')}</span> {proposal.rationale}
                </p>
              )}
              <div className="mt-2 flex justify-end gap-1">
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
                  disabled={busyId === proposal.id || !formId}
                  onClick={() => handleConfirm(proposal)}
                  data-testid={`settings-proposal-confirm-${proposal.id}`}
                >
                  {t('apply')}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default SettingsProposalCard;
