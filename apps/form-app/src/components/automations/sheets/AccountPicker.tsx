import React from 'react';
import { Badge, Button } from '@dculus/ui';
import { Loader2, Plus } from 'lucide-react';
import type { Connection, ConnectionProvider } from '../../../graphql/connections';
import { useTranslation } from '../../../hooks/useTranslation';
import { connectedByText } from '../../connections/connectionText';

interface AccountPickerProps {
  provider: ConnectionProvider;
  accounts: Connection[];
  selectedId: string;
  onSelect: (id: string) => void;
  onConnect: () => void;
  isConnecting: boolean;
}

/** Accounts this user may save to, and the way to add one. */
export const AccountPicker: React.FC<AccountPickerProps> = ({
  provider,
  accounts,
  selectedId,
  onSelect,
  onConnect,
  isConnecting,
}) => {
  const { t } = useTranslation('connections');
  const isEmpty = accounts.length === 0;

  return (
    <fieldset className="space-y-2" data-testid="account-picker">
      <legend className="mb-2 text-sm font-medium" style={{ color: 'var(--tf-dark)' }}>
        {t('account.title')}
      </legend>
      {isEmpty && <p className="text-sm text-muted-foreground">{t(`account.none.${provider}`)}</p>}
      {accounts.map((account) => (
        <label
          key={account.id}
          className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg px-3 py-2 focus-within:ring-2 focus-within:ring-ring"
          style={{ border: `1px solid ${account.id === selectedId ? 'var(--tf-dark)' : 'var(--tf-border-medium)'}` }}
        >
          <input
            type="radio"
            name="connected-account"
            className="h-4 w-4 shrink-0 accent-[var(--tf-dark)]"
            checked={account.id === selectedId}
            onChange={() => onSelect(account.id)}
          />
          <span className="min-w-0 flex-1">
            <span className="block break-words text-sm" style={{ color: 'var(--tf-dark)' }}>
              {account.accountEmail}
            </span>
            <span className="block break-words text-xs text-muted-foreground">
              {connectedByText(account, t)}
              {account.shared && ` · ${t('account.shared')}`}
            </span>
          </span>
          {account.status === 'NEEDS_RECONNECT' && (
            <Badge
              variant="outline"
              className="shrink-0 text-[10px] border-[var(--tf-error-bg-md)]"
              style={{ backgroundColor: 'var(--tf-error-bg)', color: 'var(--tf-error)' }}
            >
              {t('account.needsReconnect')}
            </Badge>
          )}
        </label>
      ))}
      <Button
        type="button"
        variant={isEmpty ? 'default' : 'outline'}
        size="sm"
        className="gap-1.5"
        onClick={onConnect}
        disabled={isConnecting}
        data-testid="connect-account"
      >
        {isConnecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
        {t(isEmpty ? `account.connect.${provider}` : 'account.connectAnother')}
      </Button>
    </fieldset>
  );
};
