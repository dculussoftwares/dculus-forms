import React, { useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation } from '@apollo/client/react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Switch,
  toastError,
} from '@dculus/ui';
import { SET_CONNECTION_SHARED, type Connection } from '../../graphql/connections';
import { useErrorText } from '../../hooks/useErrorText';
import { useTranslation } from '../../hooks/useTranslation';

/**
 * Takes effect at once, unlike the step settings around it. Never put it inside a <form>: the
 * dialog's buttons would submit it.
 */
export const ShareAccountSwitch: React.FC<{ connection: Connection }> = ({ connection }) => {
  const { t } = useTranslation('connections');
  const errorText = useErrorText();
  const id = useId();
  const [setShared, { loading }] = useMutation(SET_CONNECTION_SHARED, { errorPolicy: 'none' });
  const [confirming, setConfirming] = useState(false);

  if (!connection.canManage) return null;
  const canToggle = connection.shared || connection.canShare;

  const save = async (shared: boolean) => {
    setConfirming(false);
    try {
      const result = await setShared({ variables: { id: connection.id, shared } });
      if (result.error) throw result.error;
    } catch (error: unknown) {
      toastError(t('share.error'), errorText(error));
    }
  };

  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <label htmlFor={id} className="text-sm font-medium" style={{ color: 'var(--tf-dark)' }}>
            {t('share.label')}
          </label>
          <p id={`${id}-hint`} className="text-xs text-muted-foreground">
            {t(canToggle ? 'share.description' : 'share.onlyConnector')}
          </p>
        </div>
        <Switch
          id={id}
          checked={connection.shared}
          disabled={loading || !canToggle}
          aria-describedby={`${id}-hint`}
          onCheckedChange={(next: boolean) => (next ? setConfirming(true) : void save(false))}
          data-testid="connection-share-switch"
        />
      </div>

      {/* At the page root: in place, the builder's stacking and spacing cut into the backdrop. */}
      {createPortal(
        <AlertDialog open={confirming} onOpenChange={setConfirming}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('share.confirmTitle', { values: { email: connection.accountEmail } })}</AlertDialogTitle>
              <AlertDialogDescription>{t('share.confirmBody')}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => setConfirming(false)}>{t('share.cancel')}</AlertDialogCancel>
              <AlertDialogAction onClick={() => void save(true)}>{t('share.confirm')}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>,
        document.body
      )}
    </>
  );
};
