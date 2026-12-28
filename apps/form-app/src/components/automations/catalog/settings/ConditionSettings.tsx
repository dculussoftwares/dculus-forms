import React, { useMemo } from 'react';
import { useTranslation } from '../../../../hooks/useTranslation';
import { useAutomationBuilderStore } from '../../../../store/useAutomationBuilderStore';
import { ConditionRulesEditor } from '../../builder/ConditionRulesEditor';
import { isSplitCondition } from '../../builder/graphPath';
import type { AutomationConditionNodeData } from '../../builder/types';
import { createDigestCountField } from '../digestCountField';
import type { StepSettingsProps } from '../types';

export const ConditionSettings: React.FC<StepSettingsProps> = ({ nodeId, data, readOnly }) => {
  const { t } = useTranslation('automations');
  const formFields = useAutomationBuilderStore((s) => s.formFields);
  const hasDigest = useAutomationBuilderStore((s) => s.nodes.some((n) => n.type === 'digest'));
  const isSplit = useAutomationBuilderStore((s) => isSplitCondition(nodeId, s.nodes, s.edges, s.openSplitIds));

  // Of the digest's own values only the count is worth comparing against.
  const fields = useMemo(
    () => (hasDigest ? [...formFields, createDigestCountField(t)] : formFields),
    [formFields, hasDigest, t]
  );

  return (
    <div className="space-y-4">
      <ConditionRulesEditor
        nodeId={nodeId}
        data={data as AutomationConditionNodeData}
        fields={fields}
        disabled={readOnly}
      />
      <p className="text-xs text-muted-foreground">{t(isSplit ? 'steps.split.hint' : 'steps.onlyIf.hint')}</p>
    </div>
  );
};
