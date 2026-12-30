import React, { useState } from 'react';
import { useApolloClient, useMutation } from '@apollo/client/react';
import { Settings2 } from 'lucide-react';
import { Button, toastError } from '@dculus/ui';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import { useTranslation } from '../../../hooks/useTranslation';
import type { AISettingChange, ProposalCardProps, SettingsOp } from '../../../lib/aiAgentTypes';
import { UPDATE_FORM } from '../../../graphql/mutations';
import { GET_FORM_SETTINGS_TO_MERGE } from '../../../graphql/queries';
import { settingsToSave } from '../../../lib/aiSettings';
import { parseTimeWindowInstant } from '../../../lib/timeWindowDateTime';
import { trackProposalResolved } from '../../../lib/aiProposalAnalytics';
import ProposalFrame from './ProposalFrame';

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
 * Confirmation for AI form settings changes. The change is merged into the settings as they are when
 * the user confirms, which can be long after the AI proposed it. It calls updateForm, the mutation the settings page
 * uses; the server merges the keys over the stored settings and keeps its own checks (edit access,
 * owner-only sign-in changes, quiz validation) as the final gate.
 */
const SettingsProposalCard: React.FC<ProposalCardProps<SettingsOp>> = ({ op, result, onResult, disabled }) => {
  const { t } = useTranslation('aiRecordProposals');
  const formId = useFormBuilderStore((state) => state.formId);
  // errorPolicy 'none': the client default resolves failed mutations, which would report success
  const [updateForm] = useMutation(UPDATE_FORM, { errorPolicy: 'none' });
  const client = useApolloClient();
  const [loading, setLoading] = useState(false);
  const lines = op.changes
    .map((change) => describeSettingChange(change, t))
    .filter((line): line is string => Boolean(line));

  const confirm = async () => {
    if (!formId) return;
    setLoading(true);
    try {
      const { data } = await client.query({ query: GET_FORM_SETTINGS_TO_MERGE, variables: { id: formId }, fetchPolicy: 'no-cache', errorPolicy: 'none' });
      const settings = settingsToSave(op, data?.form?.settings);
      if (!settings) throw new Error(t('settings.datesConflict'));
      await updateForm({ variables: { id: formId, input: { settings } } });
      trackProposalResolved('settings_change', 'accepted', op.changes.length);
      onResult('applied');
    } catch (error) {
      toastError(t('settings.failedTitle'), error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  };
  const dismiss = () => {
    trackProposalResolved('settings_change', 'dismissed', op.changes.length);
    onResult('dismissed');
  };

  return (
    <ProposalFrame
      icon={Settings2}
      title={t('settings.cardTitle')}
      testId="ai-card-settings"
      status={result && { done: result.outcome === 'applied', label: t(result.outcome === 'applied' ? 'applied' : 'dismissed') }}
      actions={!result && (
        <>
          <Button size="sm" variant="outline" disabled={disabled || loading} onClick={dismiss}>{t('dismiss')}</Button>
          <Button size="sm" disabled={disabled || loading || !formId} onClick={confirm} data-testid="ai-card-confirm">{t('apply')}</Button>
        </>
      )}
    >
      <ul className="space-y-0.5 text-foreground">
        {lines.map((line) => <li key={line}>{line}</li>)}
      </ul>
    </ProposalFrame>
  );
};

export default SettingsProposalCard;
