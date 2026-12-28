import React, { useState } from 'react';
import { useApolloClient } from '@apollo/client/react';
import { Button, Input, Label, toastError } from '@dculus/ui';
import { Folder, Loader2 } from 'lucide-react';
import { GET_CONNECTION_PICKER_TOKEN, type Connection } from '../../../graphql/connections';
import { useTranslation } from '../../../hooks/useTranslation';
import { createGoogleDriveFolder } from '../../../lib/googleDrive';
import { isGoogleFolderPickerConfigured, pickGoogleDriveFolder, type PickedFolder } from '../../../lib/googlePicker';
import { createOneDriveFolder } from '../../../lib/oneDriveFolders';
import {
  createOneDrivePickerSession,
  isOneDrivePickerConfigured,
  type OneDrivePickerSession,
} from '../../../lib/oneDrivePicker';
import { extractGraphQLErrorCode } from '../../../utils/graphqlErrors';
import { connectorName } from '../../connections/connectionText';
import { OneDriveFolderPicker } from '../../plugins/shared/OneDriveFolderPicker';

interface FolderFieldProps {
  connection: Connection;
  folder?: PickedFolder;
  onChange: (folder: PickedFolder | undefined) => void;
  /** The provider refused the account; the page should reload its status. */
  onNeedsReconnect: () => void;
}

/** Where a new file is created. Browsing needs the account's own access, so only its owner can. */
export const FolderField: React.FC<FolderFieldProps> = ({ connection, folder, onChange, onNeedsReconnect }) => {
  const { t } = useTranslation('connections');
  const client = useApolloClient();
  const { provider } = connection;
  const [busy, setBusy] = useState<'pick' | 'create' | null>(null);
  const [newName, setNewName] = useState<string | null>(null);
  const [oneDrive, setOneDrive] = useState<OneDrivePickerSession | null>(null);

  const isGoogle = provider === 'google';
  const canPick = isGoogle ? isGoogleFolderPickerConfigured() : isOneDrivePickerConfigured();
  const root = t(`folder.root.${provider}`);

  // Held only by the caller's local variable: never in state, the cache or storage.
  const fetchToken = async (): Promise<string> => {
    const { data, error } = await client.query({
      query: GET_CONNECTION_PICKER_TOKEN,
      variables: { id: connection.id },
      fetchPolicy: 'no-cache',
      errorPolicy: 'none',
    });
    if (error || !data) throw error ?? new Error('No access');
    return data.connectionPickerToken;
  };

  const run = async (kind: 'pick' | 'create', work: () => Promise<void>) => {
    setBusy(kind);
    try {
      await work();
    } catch (error: unknown) {
      if (extractGraphQLErrorCode(error as Error) === 'CONNECTION_NEEDS_RECONNECT') onNeedsReconnect();
      else toastError(t(kind === 'pick' ? 'folder.pickError' : 'folder.createError'), t('folder.tryAgain'));
    } finally {
      setBusy(null);
    }
  };

  const pick = () =>
    run('pick', async () => {
      if (!isGoogle) {
        setOneDrive(await createOneDrivePickerSession(connection.accountEmail));
        return;
      }
      const picked = await pickGoogleDriveFolder(await fetchToken(), t('folder.choose'));
      if (picked) onChange(picked);
    });

  const create = () => {
    const name = newName?.trim();
    if (!name || busy) return;
    void run('create', async () => {
      const token = await fetchToken();
      onChange(await (isGoogle ? createGoogleDriveFolder : createOneDriveFolder)(token, name, folder?.id));
      setNewName(null);
    });
  };

  return (
    <div className="space-y-2" role="group" aria-labelledby="sheet-folder-label">
      <p id="sheet-folder-label" className="text-sm font-medium" style={{ color: 'var(--tf-dark)' }}>
        {t('fields.folder')}
      </p>
      <p className="flex items-center gap-2 text-sm" data-testid="sheet-folder">
        <Folder aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 break-words">{folder?.name ?? root}</span>
      </p>

      {!connection.isMine ? (
        <p className="text-xs text-muted-foreground">
          {t('folder.onlyConnector', { values: { name: connectorName(connection, t) } })}
        </p>
      ) : newName !== null ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[10rem] flex-1 space-y-1">
            <Label htmlFor="sheet-new-folder">{t('folder.newName')}</Label>
            <Input
              id="sheet-new-folder"
              autoFocus
              maxLength={200}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                // Enter would apply the whole step.
                e.preventDefault();
                create();
              }}
            />
          </div>
          <Button type="button" size="sm" onClick={create} disabled={!newName.trim() || busy !== null}>
            {busy === 'create' && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
            {t('folder.create')}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setNewName(null)} disabled={busy !== null}>
            {t('folder.cancel')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {canPick && (
            <Button type="button" variant="outline" size="sm" onClick={() => void pick()} disabled={busy !== null}>
              {busy === 'pick' && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              {t('folder.choose')}
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => setNewName('')} disabled={busy !== null}>
            {t('folder.new')}
          </Button>
          {folder && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(undefined)} disabled={busy !== null}>
              {t('folder.useRoot', { values: { root } })}
            </Button>
          )}
        </div>
      )}

      {!isGoogle && (
        <OneDriveFolderPicker
          session={oneDrive}
          onClose={() => setOneDrive(null)}
          onPicked={(picked) => {
            onChange(picked);
            setOneDrive(null);
          }}
        />
      )}
    </div>
  );
};
