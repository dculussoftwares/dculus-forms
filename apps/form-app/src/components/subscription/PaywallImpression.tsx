import { useEffect } from 'react';
import { trackPaywallShown, type PaywallGate } from '../../lib/upgradeAnalytics';

/**
 * Renders nothing; records a `paywall_shown` event once when a gate's upgrade prompt appears.
 * Mount it inside the prompt so it only fires when the prompt is actually shown.
 */
export const PaywallImpression = ({ gate, surface }: { gate: PaywallGate; surface: string }) => {
  useEffect(() => {
    trackPaywallShown(gate, surface);
  }, [gate, surface]);
  return null;
};
