import type { Connection } from '../../graphql/connections';
import type { Translate } from '../automations/catalog';

/** Accounts the current user may put in a step. Owners are also sent ones that only need replacing. */
export const canUse = (connection: Connection): boolean => connection.isMine || connection.shared;

export const connectorName = (connection: Connection | null | undefined, t: Translate): string =>
  connection?.connectedBy?.name || t('account.someone');

export const connectedByText = (connection: Connection, t: Translate): string => {
  if (connection.isMine) return t('account.connectedByYou');
  if (connection.needsReplacing) return t('account.connectedByFormer');
  return t('account.connectedBy', { values: { name: connectorName(connection, t) } });
};

const ERROR_CODES = new Set([
  'expired',
  'invalid_state',
  'session_mismatch',
  'not_a_member',
  'unavailable',
  'access_denied',
  'oauth_error',
  'missing_code',
  'incomplete_access',
  'exchange_failed',
  'provider_unavailable',
]);

/** Codes come back in the URL, so anything unfamiliar gets the general message. */
export const knownConnectError = (code: string): string => (ERROR_CODES.has(code) ? code : 'unknown');

export const connectErrorText = (code: string, t: Translate): string => t(`errors.${knownConnectError(code)}`);
