import React, { useEffect, useState } from 'react';
import { useQuery } from '@apollo/client/react';
import { Button, Input, Label, LoadingSpinner } from '@dculus/ui';
import { GET_CONNECTIONS, GET_STEP_CONNECTION, type ConnectionProvider } from '../../../../graphql/connections';
import { useConnectAccount } from '../../../../hooks/useConnectAccount';
import { useConnectionReturn } from '../../../../hooks/useConnectionReturn';
import { useTranslation } from '../../../../hooks/useTranslation';
import { useAutomationBuilderStore } from '../../../../store/useAutomationBuilderStore';
import { canUse, connectedByText, connectErrorText, connectorName } from '../../../connections/connectionText';
import { Notice } from '../../../connections/Notice';
import { ShareAccountSwitch } from '../../../connections/ShareAccountSwitch';
import { useUnappliedEdits } from '../../builder/UnappliedEdits';
import type { AutomationActionNodeData } from '../../builder/types';
import { AccountPicker } from '../../sheets/AccountPicker';
import { FolderField } from '../../sheets/FolderField';
import { SheetFileStatus } from '../../sheets/SheetFileStatus';
import { useStepStates } from '../../sheets/useStepStates';
import type { StepSettingsProps } from '../types';

interface SheetApp {
  provider: ConnectionProvider;
  /** Config key of the file name. */
  nameKey: string;
  hasWorksheet?: boolean;
}

interface Fields {
  connectionId: string;
  fileName: string;
  folder?: { id: string; name: string };
  worksheet: string;
}

const DEFAULT_WORKSHEET = 'Sheet1';

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

const toFields = (config: Record<string, any>, nameKey: string): Fields => ({
  connectionId: text(config.connectionId),
  fileName: text(config[nameKey]),
  folder: config.destinationFolder?.id ? config.destinationFolder : undefined,
  worksheet: text(config.worksheetName) || DEFAULT_WORKSHEET,
});

/** Mirrors the server's stepBinding: when this changes, the step starts a new file. */
const binding = (fields: Fields): string =>
  JSON.stringify([fields.connectionId, fields.folder?.id ?? '', fields.worksheet.trim() || DEFAULT_WORKSHEET]);

const isSame = (a: Fields, b: Fields): boolean => binding(a) === binding(b) && a.fileName.trim() === b.fileName.trim();

/** Settings of a "save to a spreadsheet" step: which account, and where the file goes. */
export function createSheetSettings({ provider, nameKey, hasWorksheet = false }: SheetApp): React.FC<StepSettingsProps> {
  const SheetSettings: React.FC<StepSettingsProps> = ({ nodeId, data, form, readOnly, onApplied, onCancel }) => {
    const { t } = useTranslation('connections');
    const automationId = useAutomationBuilderStore((s) => s.automationId);
    const updateNodeData = useAutomationBuilderStore((s) => s.updateNodeData);
    const { markEdited, markClean } = useUnappliedEdits();
    const organizationId: string | undefined = form?.organization?.id;

    const config = (data as AutomationActionNodeData).config ?? {};
    const saved = toFields(config, nameKey);

    const returned = useConnectionReturn(nodeId);
    const [fields, setFields] = useState<Fields>(() => {
      const typed: Fields = { ...saved, ...(returned?.fields as Partial<Fields> | undefined) };
      const { connectionId } = returned ?? {};
      if (!connectionId || connectionId === typed.connectionId) return typed;
      // A folder belongs to one account.
      return { ...typed, connectionId, folder: undefined };
    });
    const [connectError, setConnectError] = useState(returned?.errorCode ?? null);
    const [isReplacing, setIsReplacing] = useState(false);
    const [showRequired, setShowRequired] = useState(false);

    const accountsQuery = useQuery(GET_CONNECTIONS, {
      variables: { organizationId: organizationId ?? '', provider },
      skip: readOnly || !organizationId,
      fetchPolicy: 'cache-and-network',
    });
    const accounts = (accountsQuery.data?.connections ?? []).filter(canUse);
    const selected = accounts.find((account) => account.id === fields.connectionId);
    // Not among mine or the shared ones: a colleague's, or gone.
    const isUnlisted = readOnly || (!!accountsQuery.data && !selected);
    const stepQuery = useQuery(GET_STEP_CONNECTION, {
      variables: { automationId: automationId ?? '', nodeId },
      skip: !automationId || !saved.connectionId || !isUnlisted || isReplacing,
      fetchPolicy: 'network-only',
    });
    const stepConnection = stepQuery.data?.automationStepConnection;
    const colleagues = !selected && stepConnection?.id === fields.connectionId ? stepConnection : null;
    const account = selected ?? colleagues;
    // The lookup failed, which says nothing about the account: neither unlock the step nor call it gone.
    const isUnknown =
      !isReplacing && isUnlisted && !account && !!stepQuery.error && fields.connectionId === saved.connectionId;
    const isLocked = !readOnly && !isReplacing && !!colleagues;

    const { states } = useStepStates(automationId);
    const hasFile = !!states.find((s) => s.nodeId === nodeId)?.fileUrl;

    const { connect, connecting } = useConnectAccount(organizationId, setConnectError);
    const startConnect = () => {
      setConnectError(null);
      void connect(provider, { automationId: automationId ?? undefined, nodeId, fields: { ...fields } });
    };

    // Sharing can stop while someone is typing; there is no form left to apply then.
    const isDirty = !readOnly && !isLocked && !isUnknown && !isSame(fields, saved);
    useEffect(() => {
      if (isDirty) markEdited();
      else markClean();
      return markClean;
    }, [isDirty, fields, markEdited, markClean]);

    const change = (next: Partial<Fields>) => setFields((current) => ({ ...current, ...next }));
    const selectAccount = (connectionId: string) => {
      if (connectionId === fields.connectionId) return;
      setShowRequired(false);
      setConnectError(null);
      change({ connectionId, folder: connectionId === saved.connectionId ? saved.folder : undefined });
    };

    const submit = (event: React.FormEvent) => {
      event.preventDefault();
      if (!selected) {
        setShowRequired(true);
        return;
      }
      const next: Record<string, any> = { ...config, connectionId: fields.connectionId };
      const optional = {
        [nameKey]: fields.fileName.trim(),
        destinationFolder: fields.folder,
        ...(hasWorksheet ? { worksheetName: fields.worksheet.trim() || DEFAULT_WORKSHEET } : {}),
      };
      for (const [key, value] of Object.entries(optional)) {
        if (value) next[key] = value;
        else delete next[key];
      }
      updateNodeData(nodeId, { config: next });
      onApplied();
    };

    const fileStatus = automationId && <SheetFileStatus automationId={automationId} nodeId={nodeId} />;

    const isLookingUp = !!fields.connectionId && !account && (accountsQuery.loading || stepQuery.loading);
    if (!readOnly && (isLookingUp || (!accountsQuery.data && accountsQuery.loading))) {
      return (
        <div className="flex justify-center py-8">
          <LoadingSpinner fullScreen={false} />
        </div>
      );
    }

    const reconnectButton = (
      <Button type="button" size="sm" onClick={startConnect} disabled={!!connecting} data-testid="reconnect-account">
        {t('reconnect.button')}
      </Button>
    );
    const accountNotice =
      account?.status === 'NEEDS_RECONNECT' ? (
        <Notice tone="error" action={account.isMine && !readOnly && reconnectButton}>
          {account.isMine
            ? t('reconnect.mine', { values: { email: account.accountEmail } })
            : t('reconnect.theirs', { values: { name: connectorName(account, t) } })}
        </Notice>
      ) : account?.needsReplacing && !readOnly ? (
        <Notice tone="warning">{t('replace.note')}</Notice>
      ) : null;

    if (readOnly || isLocked || isUnknown) {
      const accountRow = [
        t('account.title'),
        colleagues && [colleagues.accountEmail, connectedByText(colleagues, t)].filter(Boolean).join(' · '),
      ];
      const rows = [
        ...(isUnknown ? [] : [accountRow]),
        [t('fields.fileName'), saved.fileName || form?.title],
        [t('fields.folder'), saved.folder?.name ?? t(`folder.root.${provider}`)],
        ...(hasWorksheet ? [[t('fields.worksheet'), saved.worksheet]] : []),
      ];
      return (
        <div className="space-y-4" data-testid={isLocked ? 'sheet-settings-locked' : 'sheet-settings-readonly'}>
          {fileStatus}
          {accountNotice}
          {isUnknown && (
            <Notice
              tone="error"
              action={
                <Button type="button" variant="outline" size="sm" onClick={() => void stepQuery.refetch()}>
                  {t('account.retry')}
                </Button>
              }
            >
              {t('account.loadError')}
            </Notice>
          )}
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            {rows.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="break-words" style={{ color: 'var(--tf-dark)' }}>
                  {value || (stepQuery.loading ? '…' : t('account.notChosen'))}
                </dd>
              </div>
            ))}
          </dl>
          {isLocked && (
            <Notice
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setIsReplacing(true);
                    change({ connectionId: '', folder: undefined });
                  }}
                >
                  {t('locked.choose')}
                </Button>
              }
            >
              <p>{t('locked.body', { values: { name: connectorName(colleagues, t) } })}</p>
              {/* Nobody can share an account once its connector has left. */}
              {!colleagues?.needsReplacing && (
                <p>{t('locked.share', { values: { name: connectorName(colleagues, t) } })}</p>
              )}
            </Notice>
          )}
        </div>
      );
    }

    const isGone = !!fields.connectionId && isUnlisted && !colleagues;

    return (
      <div className="space-y-5" data-testid="sheet-settings">
        {fileStatus}
        {connectError && (
          <Notice tone="error">
            <p className="font-medium">{t('errors.title')}</p>
            <p>{connectErrorText(connectError, t)}</p>
          </Notice>
        )}
        {accountsQuery.error && !accountsQuery.data ? (
          <Notice
            tone="error"
            action={
              <Button type="button" variant="outline" size="sm" onClick={() => void accountsQuery.refetch()}>
                {t('account.retry')}
              </Button>
            }
          >
            {t('account.loadError')}
          </Notice>
        ) : (
          <>
            {isGone && <Notice tone="warning">{t('account.removed')}</Notice>}
            <AccountPicker
              provider={provider}
              accounts={accounts}
              selectedId={fields.connectionId}
              onSelect={selectAccount}
              onConnect={startConnect}
              isConnecting={!!connecting}
            />
            {isReplacing && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="-ml-2"
                onClick={() => {
                  setIsReplacing(false);
                  setShowRequired(false);
                  setFields(saved);
                }}
              >
                {t('locked.keep')}
              </Button>
            )}
          </>
        )}
        {accountNotice}
        {selected && <ShareAccountSwitch key={selected.id} connection={selected} />}

        <form onSubmit={submit} className="space-y-5" noValidate>
          {selected && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor={`file-name-${nodeId}`}>{t('fields.fileName')}</Label>
                <Input
                  id={`file-name-${nodeId}`}
                  value={fields.fileName}
                  maxLength={200}
                  placeholder={form?.title}
                  aria-describedby={`file-name-hint-${nodeId}`}
                  onChange={(e) => change({ fileName: e.target.value })}
                />
                <p id={`file-name-hint-${nodeId}`} className="text-xs text-muted-foreground">
                  {t('fields.fileNameHint')}
                </p>
              </div>
              {hasWorksheet && (
                <div className="space-y-1.5">
                  <Label htmlFor={`worksheet-${nodeId}`}>{t('fields.worksheet')}</Label>
                  <Input
                    id={`worksheet-${nodeId}`}
                    value={fields.worksheet}
                    maxLength={31}
                    placeholder={DEFAULT_WORKSHEET}
                    onChange={(e) => change({ worksheet: e.target.value })}
                  />
                </div>
              )}
              <FolderField
                key={selected.id}
                connection={selected}
                folder={fields.folder}
                onChange={(folder) => change({ folder })}
                onNeedsReconnect={() => void accountsQuery.refetch()}
              />
              {hasFile && binding(fields) !== binding(saved) && <Notice>{t('folder.newFile')}</Notice>}
            </>
          )}
          {showRequired && !selected && <Notice tone="error">{t('account.required')}</Notice>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onCancel}>
              {t('step.cancel')}
            </Button>
            <Button type="submit" disabled={!selected} data-testid="sheet-settings-apply">
              {t('step.apply')}
            </Button>
          </div>
        </form>
      </div>
    );
  };
  return SheetSettings;
}
