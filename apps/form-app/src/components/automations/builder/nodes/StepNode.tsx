import React from 'react';
import type { NodeProps } from '@xyflow/react';
import { Handle, Position } from '@xyflow/react';
import { useTranslation } from '../../../../hooks/useTranslation';
import { useAutomationBuilderStore } from '../../../../store/useAutomationBuilderStore';
import { definitionForNode, nodeTitle } from '../../catalog';
import { useStepContext } from '../../catalog/useStepContext';
import { isSplitCondition } from '../graphPath';
import { DEFAULT_DIMENSIONS, type AutomationNode } from '../layout';
import type { AutomationNodeType } from '../types';
import { issueText } from '../validation';
import { NodeCard } from './NodeCard';

/** Every canvas card except End, drawn from its catalog definition. */
export const StepNode: React.FC<NodeProps<AutomationNode>> = ({ id, type, data, selected }) => {
  const { t } = useTranslation('automations');
  const ctx = useStepContext();
  const triggerType = useAutomationBuilderStore((s) => s.triggerType);
  const isReadOnly = useAutomationBuilderStore((s) => s.isReadOnly);
  const removeNode = useAutomationBuilderStore((s) => s.removeNode);
  const errors = useAutomationBuilderStore((s) => s.validationErrorsByNode[id]);
  const isSplit = useAutomationBuilderStore((s) => isSplitCondition(id, s.nodes, s.edges, s.openSplitIds));

  const node = { id, type, data };
  const definition = definitionForNode(node, triggerType, isSplit);
  const Icon = definition.icon;
  const isStart = type === 'trigger';
  const isCondition = type === 'condition';
  const hasServerError = Boolean(errors?.length);

  return (
    <NodeCard
      stepType={definition.id}
      selected={selected}
      hasError={hasServerError}
      errorMessages={errors?.map((e) => issueText(e, t))}
      showTargetHandle={!isStart}
      showSourceHandle={!isCondition}
      icon={<Icon className="h-4 w-4" style={{ color: definition.color }} />}
      iconBg={definition.background}
      title={nodeTitle(node, definition, t)}
      subtitle={definition.summary(data ?? {}, ctx)}
      width={DEFAULT_DIMENSIONS[type as AutomationNodeType].width}
      showSetupRequired={definition.needsSetup(data ?? {}, ctx)}
      setupRequiredLabel={t('builder.nodes.action.setupRequired')}
      onDelete={isReadOnly || isStart ? undefined : () => removeNode(id)}
      deleteLabel={t(isSplit ? 'builder.nodes.removeSplit' : 'builder.nodes.removeStep')}
    >
      {/* The "Yes"/"No" labels are drawn on the outgoing edges (AddStepEdge). These sit over the full
          card height, outside the content flow, so 30%/70% are relative to the whole card. */}
      {isCondition && (
        <div className="absolute inset-y-0 right-0 w-2" data-testid="condition-branch-handles">
          <Handle type="source" position={Position.Right} id="true" style={{ top: '30%' }} className="!bg-[var(--tf-green)]" />
          <Handle type="source" position={Position.Right} id="false" style={{ top: '70%' }} className="!bg-[var(--tf-error)]" />
        </div>
      )}
    </NodeCard>
  );
};
