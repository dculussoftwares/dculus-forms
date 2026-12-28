import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { useLazyQuery, useMutation, useQuery } from '@apollo/client/react';
import { CombinedGraphQLErrors } from '@apollo/client';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Card,
  LoadingSpinner,
  toastError,
  toastSuccess,
} from '@dculus/ui';
import { Loader2, Plus } from 'lucide-react';
import { useAuthContext } from '../../contexts/AuthContext';
import {
  DELETE_CONNECTION,
  GET_CONNECTION_USAGE,
  GET_CONNECTIONS,
  type Connection,
  type ConnectionUsage,
} from '../../graphql/connections';
import { useConnectAccount } from '../../hooks/useConnectAccount';
import { useConnectionReturn } from '../../hooks/useConnectionReturn';
import { useErrorText } from '../../hooks/useErrorText';
import { useTranslation } from '../../hooks/useTranslation';
import { availableAccountProviders } from '../../lib/edition';
import { connectedByText, connectErrorText, connectorName } from '../connections/connectionText';
import { Notice } from '../connections/Notice';
import { ShareAccountSwitch } from '../connections/ShareAccountSwitch';
import { GoogleSheetsIcon, MicrosoftExcelIcon } from '../Responses/SheetsBrandIcons';

const ICONS = { google: GoogleSheetsIcon, microsoft: MicrosoftExcelIcon };

/** The automations a refused removal names, or null when it failed for another reason. */
function automationsInUse(error: unknown): ConnectionUsage[] | null {
  if (!CombinedGraphQLErrors.is(error)) return null;
  const match = error.errors.find((e) => e.extensions?.code === 'CONNECTION_IN_USE');
  return match ? ((match.extensions?.automations as ConnectionUsage[] | undefined) ?? []) : null;
}

const UsageList: React.FC<{ usage: ConnectionUsage[] }> = ({ usage }) => {
  const { t } = useTranslation('connections');
  return (
    <ul className="mt-1 list-disc space-y-1 pl-4">
      {usage.map((item) => (
        <li key={item.automationId}>
          <Link
            to={`/dashboard/form/${item.formId}/builder/automations/${item.automationId}`}
            className="break-words underline underline-offset-2"
          >
            {t('settings.usedIn', { values: { automation: item.automationName, form: item.formTitle } })}
          </Link>
        </li>
      ))}
    </ul>
  );
};

interface AccountRowProps {
  connection: Connection;
  onReconnect: () => void;
  isConnecting: boolean;
  onRemoved: () => void;
}

const AccountRow: React.FC<AccountRowProps> = ({ connection, onReconnect, isConnecting, onRemoved }) => {
  const { t } = useTranslation('connections');
  const errorText = useErrorText();
  const [confirming, setConfirming] = useState(false);
  const [blockedBy, setBlockedBy] = useState<ConnectionUsage[] | null>(null);
  const [remove, { loading: isRemoving }] = useMutation(DELETE_CONNECTION, { errorPolicy: 'none' });
  const [loadUsage, usageQuery] = useLazyQuery(GET_CONNECTION_USAGE, { fetchPolicy: 'network-only' });
  const usage = usageQuery.data?.connectionUsage;

  const { accountEmail, canManage, isMine, needsReplacing } = connection;
  const needsReconnect = connection.status === 'NEEDS_RECONNECT';
  const Icon = ICONS[connection.provider];

  const handleRemove = async () => {
    setConfirming(false);
    setBlockedBy(null);
    try {
      const result = await remove({ variables: { id: connection.id } });
      if (result.error) throw result.error;
      toastSuccess(t('settings.removed'), accountEmail);
      onRemoved();
    } catch (error: unknown) {
      const automations = automationsInUse(error);
      if (automations) setBlockedBy(automations);
      else toastError(t('settings.removeError'), errorText(error));
    }
  };

  return (
    <Card className="space-y-4 p-5" data-testid="account-row">
      <div className="flex flex-wrap items-start gap-3">
        <Icon className="mt-0.5 h-6 w-6 shrink-0" />
        <div className="min-w-[10rem] flex-1">
          <h2 className="break-words text-sm font-semibold text-[#3c323e]">{accountEmail}</h2>
          <p className="text-xs text-[#655d67]">{connectedByText(connection, t)}</p>
        </div>
        {needsReconnect && (
          <Badge variant="outline" style={{ backgroundColor: 'var(--tf-error-bg)', color: 'var(--tf-error)' }}>
            {t('account.needsReconnect')}
          </Badge>
        )}
        {needsReplacing && <Badge variant="outline">{t('account.needsReplacing')}</Badge>}
        {canManage && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setConfirming(true)}
            disabled={isRemoving}
            aria-label={t('settings.removeLabel', { values: { email: accountEmail } })}
          >
            {t('settings.remove')}
          </Button>
        )}
      </div>

      {needsReconnect && (
        <Notice
          tone="error"
          action={
            isMine && (
              <Button type="button" size="sm" onClick={onReconnect} disabled={isConnecting}>
                {t('reconnect.button')}
              </Button>
            )
          }
        >
          {isMine
            ? t('reconnect.mine', { values: { email: accountEmail } })
            : t('reconnect.theirs', { values: { name: connectorName(connection, t) } })}
        </Notice>
      )}
      {needsReplacing && <Notice tone="warning">{t('replace.note')}</Notice>}

      {canManage && <ShareAccountSwitch connection={connection} />}

      {blockedBy ? (
        <Notice tone="error">
          <p>{t('settings.inUse')}</p>
          <UsageList usage={blockedBy} />
        </Notice>
      ) : usage ? (
        <div className="text-xs text-[#655d67]">
          {usage.length === 0 ? (
            t('settings.notUsed')
          ) : (
            <>
              {t('settings.usage')}
              <UsageList usage={usage} />
            </>
          )}
        </div>
      ) : (
        canManage && (
          <button
            type="button"
            className="text-xs text-[#655d67] underline underline-offset-2"
            onClick={() => void loadUsage({ variables: { id: connection.id } })}
          >
            {t('settings.showUsage')}
          </button>
        )
      )}

      {createPortal(
        <AlertDialog open={confirming} onOpenChange={setConfirming}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('settings.removeTitle', { values: { email: accountEmail } })}</AlertDialogTitle>
              <AlertDialogDescription>{t('settings.removeBody')}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => setConfirming(false)}>{t('settings.cancel')}</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => void handleRemove()}>
                {t('settings.remove')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>,
        document.body
      )}
    </Card>
  );
};

/** Organization settings: the accounts automations may save to. */
export function AccountsSettings() {
  const { t } = useTranslation('connections');
  const { activeOrganization } = useAuthContext();
  const organizationId = activeOrganization?.id;
  const { data, loading, error, refetch } = useQuery(GET_CONNECTIONS, {
    variables: { organizationId: organizationId ?? '' },
    skip: !organizationId,
    fetchPolicy: 'cache-and-network',
  });

  const returned = useConnectionReturn();
  const [connectError, setConnectError] = useState(returned?.errorCode ?? null);
  useEffect(() => {
    if (returned?.connectionId) toastSuccess(t('settings.connected'));
  }, [returned]);
  const { connect, connecting } = useConnectAccount(organizationId, setConnectError);

  const connections = data?.connections ?? [];

  return (
    <div className="space-y-4" data-testid="accounts-settings">
      <div className="mb-6 space-y-3">
        <div>
          <h1 className="text-2xl font-semibold text-[#262627]">{t('settings.title')}</h1>
          <p className="mt-1 text-sm text-[#655d67]">{t('settings.subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {availableAccountProviders().map((provider) => (
            <Button
              key={provider}
              type="button"
              variant="outline"
              className="gap-1.5"
              onClick={() => void connect(provider)}
              disabled={!!connecting || !organizationId}
            >
              {connecting === provider ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {t(`account.connect.${provider}`)}
            </Button>
          ))}
        </div>
      </div>

      {connectError && (
        <Notice tone="error">
          <p className="font-medium">{t('errors.title')}</p>
          <p>{connectErrorText(connectError, t)}</p>
        </Notice>
      )}

      {!data && loading ? (
        <div className="flex justify-center py-10">
          <LoadingSpinner fullScreen={false} />
        </div>
      ) : error && !data ? (
        <Notice
          tone="error"
          action={
            <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>
              {t('account.retry')}
            </Button>
          }
        >
          {t('account.loadError')}
        </Notice>
      ) : connections.length === 0 ? (
        <p className="py-8 text-center text-sm text-[#655d67]">{t('settings.empty')}</p>
      ) : (
        connections.map((connection) => (
          <AccountRow
            key={connection.id}
            connection={connection}
            onReconnect={() => void connect(connection.provider)}
            isConnecting={!!connecting}
            onRemoved={() => void refetch()}
          />
        ))
      )}
    </div>
  );
}
