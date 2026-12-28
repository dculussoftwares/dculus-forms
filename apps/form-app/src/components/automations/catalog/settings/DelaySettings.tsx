import React from 'react';
import { Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dculus/ui';
import { useTranslation } from '../../../../hooks/useTranslation';
import { useAutomationBuilderStore } from '../../../../store/useAutomationBuilderStore';
import type { AutomationDelayNodeData, DelayUnit } from '../../builder/types';
import type { StepSettingsProps } from '../types';

export const DelaySettings: React.FC<StepSettingsProps> = ({ nodeId, data, readOnly }) => {
  const { t } = useTranslation('automations');
  const updateNodeData = useAutomationBuilderStore((s) => s.updateNodeData);
  const { amount, unit } = data as AutomationDelayNodeData;

  return (
    <fieldset disabled={readOnly} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="delay-amount">{t('builder.panel.delay.amountLabel')}</Label>
        <Input
          id="delay-amount"
          type="number"
          min={1}
          value={amount ?? 1}
          onChange={(e) => updateNodeData(nodeId, { amount: Math.max(1, Number(e.target.value) || 1) })}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="delay-unit">{t('builder.panel.delay.unitLabel')}</Label>
        <Select value={unit ?? 'hours'} onValueChange={(next) => updateNodeData(nodeId, { unit: next as DelayUnit })}>
          <SelectTrigger id="delay-unit">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="minutes">{t('builder.nodes.delay.units.minutes')}</SelectItem>
            <SelectItem value="hours">{t('builder.nodes.delay.units.hours')}</SelectItem>
            <SelectItem value="days">{t('builder.nodes.delay.units.days')}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <p className="text-xs text-muted-foreground">{t('builder.panel.delay.hint')}</p>
    </fieldset>
  );
};
