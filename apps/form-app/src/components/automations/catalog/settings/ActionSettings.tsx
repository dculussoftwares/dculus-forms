import React, { lazy, useMemo } from 'react';
import { useTranslation } from '../../../../hooks/useTranslation';
import { useAutomationBuilderStore } from '../../../../store/useAutomationBuilderStore';
import type { ConfigFormProps } from '../../../../plugins/core/registry';
import type { AutomationActionNodeData } from '../../builder/types';
import type { StepSettingsProps } from '../types';

/** Adapts an app's config form (which owns its fields and has its own Apply button) to a step editor. */
export function createActionSettings(
  i18nKey: string,
  loadForm: () => Promise<{ default: React.ComponentType<ConfigFormProps> }>
): React.FC<StepSettingsProps> {
  const ConfigForm = lazy(loadForm);

  const ActionSettings: React.FC<StepSettingsProps> = ({ nodeId, data, form, readOnly, onApplied, onCancel }) => {
    const { t } = useTranslation('automations');
    const updateNodeData = useAutomationBuilderStore((s) => s.updateNodeData);
    const hasDigest = useAutomationBuilderStore((s) => s.nodes.some((n) => n.type === 'digest'));
    const { name, config } = data as AutomationActionNodeData;
    const defaultName = t(`steps.${i18nKey}.name`);

    // The forms reset their fields whenever this object changes identity, so it must not be rebuilt
    // by an unrelated store update while someone is typing.
    const initialData = useMemo(
      () => ({ name: name ?? defaultName, config: config ?? {}, events: ['form.submitted'] }),
      [name, config, defaultName]
    );

    return (
      <fieldset disabled={readOnly} className="contents">
        <ConfigForm
          form={form}
          initialData={initialData}
          instanceKey={nodeId}
          mode={config && Object.keys(config).length > 0 ? 'edit' : 'create'}
          isSaving={false}
          hideEventsSection
          readOnly={readOnly}
          digestContext={{ available: hasDigest }}
          submitLabelOverride={t('builder.panel.action.applyButton')}
          onSave={async (result: { name: string; config: Record<string, any> }) => {
            updateNodeData(nodeId, { name: result.name, config: result.config });
            onApplied();
          }}
          onCancel={onCancel}
        />
      </fieldset>
    );
  };
  return ActionSettings;
}
