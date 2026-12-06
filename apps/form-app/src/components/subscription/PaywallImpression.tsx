import { useEffect, useRef } from 'react';
import { trackPaywallShown, type PaywallGate } from '../../lib/upgradeAnalytics';

/**
 * Renders nothing; records a `paywall_shown` event once when a gate's upgrade prompt appears.
 * Mount it inside the prompt so it only fires when the prompt is actually shown.
 *
 * The ref survives StrictMode's development-only second effect run (same component instance), so
 * one appearance sends one event; a genuine remount gets a new ref and is counted again.
 */
export const PaywallImpression = ({ gate, surface }: { gate: PaywallGate; surface: string }) => {
  const trackedKey = useRef<string | null>(null);
  useEffect(() => {
    const key = `${gate}|${surface}`;
    if (trackedKey.current === key) return;
    trackedKey.current = key;
    trackPaywallShown(gate, surface);
  }, [gate, surface]);
  return null;
};
