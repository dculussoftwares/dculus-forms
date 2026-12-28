import { useEffect, useMemo, useState } from 'react';
import { useAutomationBuilderStore } from '../../../store/useAutomationBuilderStore';
import { walkMainPath } from './graphPath';

export type AutomationView = 'steps' | 'canvas';

const STORAGE_KEY = 'dculus:automation-builder:view';

export function readPreferredView(): AutomationView {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'canvas' ? 'canvas' : 'steps';
  } catch {
    return 'steps';
  }
}

function savePreferredView(view: AutomationView): void {
  try {
    localStorage.setItem(STORAGE_KEY, view);
  } catch {
    // Storage can be blocked; the choice then lasts for this visit only.
  }
}

/**
 * Which builder view is showing. The user's choice is remembered for this browser. A split can only
 * be drawn on the canvas, so it moves the view there without changing that choice, and the view
 * stays put when the split is removed rather than jumping mid-edit.
 */
export function useAutomationView(automationId: string) {
  const nodes = useAutomationBuilderStore((s) => s.nodes);
  const edges = useAutomationBuilderStore((s) => s.edges);
  const openSplitIds = useAutomationBuilderStore((s) => s.openSplitIds);
  // The store outlives this page: until loadGraph runs it still holds the last automation.
  const isLoaded = useAutomationBuilderStore((s) => s.automationId === automationId);
  const [chosen, setChosen] = useState<AutomationView>(readPreferredView);

  const canShowSteps = useMemo(
    () => !isLoaded || walkMainPath(nodes, edges, openSplitIds).complete,
    [isLoaded, nodes, edges, openSplitIds]
  );

  useEffect(() => {
    if (!canShowSteps) setChosen('canvas');
  }, [canShowSteps]);

  return {
    isLoaded,
    view: canShowSteps ? chosen : 'canvas',
    canShowSteps,
    setView: (view: AutomationView) => {
      setChosen(view);
      savePreferredView(view);
    },
  } as const;
}
