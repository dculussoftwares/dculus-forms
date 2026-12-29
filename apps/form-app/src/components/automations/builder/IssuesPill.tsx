import React, { useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@dculus/ui';
import { useTranslation } from '../../../hooks/useTranslation';
import { useAutomationBuilderStore } from '../../../store/useAutomationBuilderStore';
import { definitionForNode, nodeTitle } from '../catalog';
import { isSplitCondition } from './graphPath';
import { STEP_PANEL_ID } from './NodeConfigPanel';
import { useUnappliedEdits } from './UnappliedEdits';
import { issueText } from './validation';

interface IssuesPillProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Set when the popover was opened because a publish was refused, to say why. */
  blockingPublish: boolean;
}

/**
 * "N issues" — everything the server says currently stops this draft from being published, as of
 * its last autosave. Clicking an issue selects the offending step. The draft saves regardless;
 * these only gate Publish.
 */
export const IssuesPill: React.FC<IssuesPillProps> = ({ open, onOpenChange, blockingPublish }) => {
  const { t } = useTranslation('automations');
  const nodes = useAutomationBuilderStore((s) => s.nodes);
  const edges = useAutomationBuilderStore((s) => s.edges);
  const openSplitIds = useAutomationBuilderStore((s) => s.openSplitIds);
  const triggerType = useAutomationBuilderStore((s) => s.triggerType);
  const { guard } = useUnappliedEdits();
  const validationErrorsByNode = useAutomationBuilderStore((s) => s.validationErrorsByNode);
  const structuralErrors = useAutomationBuilderStore((s) => s.structuralErrors);
  const setSelectedNodeId = useAutomationBuilderStore((s) => s.setSelectedNodeId);

  const picked = useRef(false);

  const nodeIssues = Object.entries(validationErrorsByNode).flatMap(([nodeId, errors]) =>
    errors.map((error) => ({ nodeId, error }))
  );
  const total = nodeIssues.length + structuralErrors.length;
  if (total === 0) return null;

  const nodeLabel = (nodeId: string) => {
    const node = nodes.find((n) => n.id === nodeId);
    if (!node) return null;
    return nodeTitle(
      node,
      definitionForNode(node, triggerType, isSplitCondition(nodeId, nodes, edges, openSplitIds)),
      t
    );
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid="automation-issues-pill"
          className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium shrink-0"
          style={{ backgroundColor: 'var(--tf-error-bg)', color: 'var(--tf-error)', border: '1px solid var(--tf-error-bg-md)' }}
        >
          <AlertTriangle className="h-3 w-3" />
          {t('builder.header.issuesPill', { values: { count: total } })}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-80 p-0"
        // After picking an issue the focus belongs in its step's settings, which only take it by
        // themselves when they were not open yet.
        onCloseAutoFocus={(event) => {
          const panel = picked.current ? document.getElementById(STEP_PANEL_ID) : null;
          picked.current = false;
          if (!panel) return;
          event.preventDefault();
          panel.focus({ preventScroll: true });
        }}
      >
        {blockingPublish && (
          <p className="px-4 pt-3 text-sm font-medium" style={{ color: 'var(--tf-dark)' }}>
            {t('builder.header.issuesBlockingTitle', { values: { count: total } })}
          </p>
        )}
        <ul className="max-h-64 overflow-y-auto py-2">
          {nodeIssues.map(({ nodeId, error }, index) => (
            <li key={`${nodeId}-${error.code}-${index}`}>
              <button
                type="button"
                className="w-full px-4 py-2 text-left text-xs hover:bg-[rgba(87,84,91,0.04)]"
                onClick={() => {
                  picked.current = true;
                  onOpenChange(false);
                  guard(() => setSelectedNodeId(nodeId));
                }}
              >
                {nodeLabel(nodeId) && <span className="block font-medium text-muted-foreground">{nodeLabel(nodeId)}</span>}
                {issueText(error, t)}
              </button>
            </li>
          ))}
          {structuralErrors.map((error, index) => (
            <li key={`structural-${error.code}-${index}`} className="px-4 py-2 text-xs">
              {error.message}
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
};
