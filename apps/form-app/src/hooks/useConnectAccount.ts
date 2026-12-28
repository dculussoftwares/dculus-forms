import { useState } from 'react';
import { useMutation } from '@apollo/client/react';
import { trackEvent } from '@dculus/utils';
import { START_CONNECTION, type ConnectionProvider } from '../graphql/connections';
import { getApiBaseUrl } from '../lib/config';
import { saveConnectionTrip, type ConnectionTrip } from '../lib/connectionReturn';
import { markIntentionalNavigation } from '../lib/intentionalNavigation';
import { openExternalPage } from '../lib/openExternalPage';
import { extractGraphQLErrorCode } from '../utils/graphqlErrors';

/** Sends the user to the provider's sign-in page; they come back to the page they left. */
export function useConnectAccount(organizationId: string | undefined, onError: (code: string) => void) {
  const [startConnection] = useMutation(START_CONNECTION, { errorPolicy: 'none' });
  const [connecting, setConnecting] = useState<ConnectionProvider | null>(null);

  const connect = async (provider: ConnectionProvider, trip: Omit<ConnectionTrip, 'path'> = {}) => {
    if (!organizationId || connecting) return;
    setConnecting(provider);
    try {
      const result = await startConnection({
        variables: { organizationId, provider, returnTo: window.location.pathname + window.location.search },
      });
      if (result.error) throw result.error;
      const path = result.data?.startConnection;
      if (!path?.startsWith('/api/')) throw new Error('Unexpected sign-in address');
      trackEvent('connection_started', { provider, surface: trip.nodeId ? 'step' : 'settings' });
      saveConnectionTrip(trip);
      markIntentionalNavigation();
      openExternalPage(getApiBaseUrl() + path);
    } catch (error: unknown) {
      setConnecting(null);
      const isUnavailable = extractGraphQLErrorCode(error as Error) === 'CONNECTION_PROVIDER_UNAVAILABLE';
      onError(isUnavailable ? 'provider_unavailable' : 'unknown');
    }
  };

  return { connect, connecting };
}
