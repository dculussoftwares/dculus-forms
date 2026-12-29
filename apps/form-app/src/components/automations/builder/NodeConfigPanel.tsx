import React, { useEffect, useRef } from 'react';
import { Button } from '@dculus/ui';
import { X } from 'lucide-react';
import { useTranslation } from '../../../hooks/useTranslation';
import { useAutomationBuilderStore } from '../../../store/useAutomationBuilderStore';
import { definitionForNode, stepName } from '../catalog';
import { isSplitCondition } from './graphPath';
import { StepSettings } from './StepSettings';
import { useUnappliedEdits } from './UnappliedEdits';

export const STEP_PANEL_ID = 'automation-step-panel';

/** The canvas's side panel: settings of the selected step. */
export const NodeConfigPanel: React.FC<{ form?: any }> = ({ form }) => {
  const { t } = useTranslation('automations');
  const node = useAutomationBuilderStore((s) => s.nodes.find((n) => n.id === s.selectedNodeId));
  const triggerType = useAutomationBuilderStore((s) => s.triggerType);
  const setSelectedNodeId = useAutomationBuilderStore((s) => s.setSelectedNodeId);
  const isSplit = useAutomationBuilderStore(
    (s) => !!s.selectedNodeId && isSplitCondition(s.selectedNodeId, s.nodes, s.edges, s.openSplitIds)
  );
  const { guard } = useUnappliedEdits();

  const nodeId = node?.id;
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (nodeId) panelRef.current?.focus({ preventScroll: true });
  }, [nodeId]);

  if (!node) return null;
  const title = stepName(definitionForNode(node, triggerType, isSplit), t);
  const close = () => setSelectedNodeId(null);

  return (
    <div
      ref={panelRef}
      id={STEP_PANEL_ID}
      tabIndex={-1}
      role="region"
      aria-label={title}
      className="absolute inset-0 z-10 h-full overflow-y-auto bg-white outline-none dark:bg-card md:static md:w-[420px] md:shrink-0"
      style={{ borderLeft: '1px solid var(--tf-border)' }}
      data-testid="automation-node-config-panel"
    >
      <div
        className="flex items-center justify-between px-5 py-4 sticky top-0 bg-white dark:bg-card z-10"
        style={{ borderBottom: '1px solid var(--tf-border-light)' }}
      >
        <h2 className="text-sm font-semibold" style={{ color: 'var(--tf-dark)' }}>
          {title}
        </h2>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 w-7 p-0"
          onClick={() => guard(close)}
          aria-label={t('builder.panel.close')}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
      <div className="p-5 pb-28">
        <StepSettings key={node.id} node={node} form={form} onClose={close} />
      </div>
    </div>
  );
};
