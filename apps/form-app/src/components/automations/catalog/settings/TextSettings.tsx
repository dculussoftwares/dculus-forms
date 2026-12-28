import React from 'react';
import { useTranslation } from '../../../../hooks/useTranslation';
import type { StepSettingsProps } from '../types';

/** For a block with nothing to configure: just says what it does. */
export function createTextSettings(descriptionKey: string): React.FC<StepSettingsProps> {
  const TextSettings: React.FC<StepSettingsProps> = () => {
    const { t } = useTranslation('automations');
    return <p className="text-sm text-muted-foreground">{t(descriptionKey)}</p>;
  };
  return TextSettings;
}
