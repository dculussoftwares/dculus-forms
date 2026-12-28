import { useEffect, useState } from 'react';
import { trackEvent } from '@dculus/utils';
import { knownConnectError } from '../components/connections/connectionText';
import { clearConnectionReturn, readConnectionReturn, type ConnectionReturn } from '../lib/connectionReturn';

/** What the trip to Google or Microsoft brought back to this page, once; the address is cleaned up. */
export function useConnectionReturn(nodeId?: string): ConnectionReturn | null {
  const [returned] = useState(() => readConnectionReturn(nodeId));
  useEffect(() => {
    clearConnectionReturn();
    if (returned?.errorCode) {
      trackEvent('connection_failed', {
        reason: knownConnectError(returned.errorCode),
        surface: returned.nodeId ? 'step' : 'settings',
      });
    }
  }, [returned]);
  return returned;
}
