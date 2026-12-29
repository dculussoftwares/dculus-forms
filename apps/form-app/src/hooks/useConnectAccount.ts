import { useEffect, useState } from 'react';
import { useMutation } from '@apollo/client/react';
import { trackEvent } from '@dculus/utils';
import { START_CONNECTION, type ConnectionProvider } from '../graphql/connections';
import { persistSelectedNodeId } from '../components/automations/builder/draftStorage';
import { getApiBaseUrl } from '../lib/config';
import { currentPath, saveConnectionTrip, type ConnectionTrip } from '../lib/connectionReturn';
import { markIntentionalNavigation } from '../lib/intentionalNavigation';
import { openExternalPage } from '../lib/openExternalPage';
import { extractGraphQLErrorCode } from '../utils/graphqlErrors';

/** Sends the user to the provider's sign-in page; they come back to the page they left. */
export function useConnectAccount(organizationId: string | undefined, onError: (code: string) => void) {
  const [startConnection] = useMutation(START_CONNECTION, { errorPolicy: 'none' });
  const [connecting, setConnecting] = useState<ConnectionProvider | null>(null);

  // Going back from the sign-in page can bring this page back exactly as it was left.
  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setConnecting(null);
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  const connect = async (provider: ConnectionProvider, trip: Omit<ConnectionTrip, 'path'> = {}) => {
    if (!organizationId || connecting) return;
    setConnecting(provider);
    // Read now: the user can move on while the request is pending, but returns to where they asked.
    const path = currentPath();
    try {
      const result = await startConnection({
        variables: { organizationId, provider, returnTo: path },
      });
      if (result.error) throw result.error;
      const signInPath = result.data?.startConnection;
      if (!signInPath?.startsWith('/api/')) throw new Error('Unexpected sign-in address');
      trackEvent('connection_started', { provider, surface: trip.nodeId ? 'step' : 'settings' });
      saveConnectionTrip({ ...trip, path });
      if (trip.automationId && trip.nodeId) persistSelectedNodeId(trip.automationId, trip.nodeId);
      markIntentionalNavigation();
      openExternalPage(getApiBaseUrl() + signInPath);
    } catch (error: unknown) {
      setConnecting(null);
      const isUnavailable = extractGraphQLErrorCode(error as Error) === 'CONNECTION_PROVIDER_UNAVAILABLE';
      onError(isUnavailable ? 'provider_unavailable' : 'unknown');
    }
  };

  return { connect, connecting };
}
