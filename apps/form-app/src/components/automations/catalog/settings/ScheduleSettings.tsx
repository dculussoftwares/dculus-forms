import React from 'react';
import { useTranslation } from '../../../../hooks/useTranslation';
import { ScheduleTriggerEditor } from '../../builder/ScheduleTriggerEditor';
import type { StepSettingsProps } from '../types';

export const ScheduleSettings: React.FC<StepSettingsProps> = ({ readOnly }) => {
  const { t } = useTranslation('automations');
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t('builder.panel.trigger.descriptionSchedule')}</p>
      <ScheduleTriggerEditor disabled={readOnly} />
    </div>
  );
};
