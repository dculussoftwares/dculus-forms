import React from 'react';
import { Checkbox, Label } from '@dculus/ui';
import { useTranslation } from '../../../../hooks/useTranslation';
import { useAutomationBuilderStore } from '../../../../store/useAutomationBuilderStore';
import { DigestFiltersEditor } from '../../builder/DigestFiltersEditor';
import type { AutomationDigestNodeData } from '../../builder/types';
import type { StepSettingsProps } from '../types';

export const DigestSettings: React.FC<StepSettingsProps> = ({ nodeId, data, form, readOnly }) => {
  const { t } = useTranslation('automations');
  const updateNodeData = useAutomationBuilderStore((s) => s.updateNodeData);
  const fields = useAutomationBuilderStore((s) => s.formFields);
  const { filters, includeExistingResponses } = data as AutomationDigestNodeData;
  const includeExisting = includeExistingResponses === true;

  return (
    <fieldset disabled={readOnly} className="space-y-4">
      <DigestFiltersEditor
        filters={filters ?? []}
        fields={fields}
        formId={form?.id}
        disabled={readOnly}
        onChange={(next) => updateNodeData(nodeId, { filters: next })}
      />

      <p className="text-xs text-muted-foreground">{t('builder.panel.digest.hint')}</p>

      {/* Opt-in backfill, and unchecked is the safe default. Unchecked sends
          `includeExistingResponses: false`, so activation anchors the first run at that moment.
          Checking it sends `true`, which makes the first run cover every response the form has
          ever received — a per-response email action then messages every one of those people. */}
      <div className="space-y-2 pt-1">
        <div className="flex items-start gap-2.5">
          <Checkbox
            id="digest-include-existing"
            checked={includeExisting}
            disabled={readOnly}
            onCheckedChange={(checked) => updateNodeData(nodeId, { includeExistingResponses: checked === true })}
          />
          <Label htmlFor="digest-include-existing" className="text-sm font-normal leading-snug cursor-pointer">
            {t('builder.panel.digest.includeExistingLabel')}
          </Label>
        </div>
        <p className="text-xs text-muted-foreground pl-[26px]">
          {includeExisting
            ? t('builder.panel.digest.includeExistingWarning')
            : t('builder.panel.digest.includeExistingHint')}
        </p>
      </div>
    </fieldset>
  );
};
