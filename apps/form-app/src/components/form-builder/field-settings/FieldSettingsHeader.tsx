import React from 'react';
import { Type, Loader2, Check, AlertCircle, CloudOff } from 'lucide-react';
import { FormField, FieldType } from '@dculus/types';
import { useTranslation } from '../../../hooks';
import type { FieldSaveStatus } from '../../../hooks/types';
import { getFieldTypeConfig } from '../shared/fieldTypeVisuals';

/** Same icon as the field's card and the field picker, so the panel header never drifts from them. */
const FieldTypeIcon: React.FC<{ type: FieldType }> = ({ type }) => {
  const Icon = type === FieldType.FORM_FIELD ? Type : getFieldTypeConfig(type).icon;
  return <Icon className="w-4 h-4" />;
};

const getFieldTypeLabels = (t: any) => ({
  [FieldType.TEXT_INPUT_FIELD]: t('fieldTypes.shortText'),
  [FieldType.TEXT_AREA_FIELD]: t('fieldTypes.longText'),
  [FieldType.EMAIL_FIELD]: t('fieldTypes.email'),
  [FieldType.NUMBER_FIELD]: t('fieldTypes.number'),
  [FieldType.SELECT_FIELD]: t('fieldTypes.dropdown'),
  [FieldType.RADIO_FIELD]: t('fieldTypes.radio'),
  [FieldType.CHECKBOX_FIELD]: t('fieldTypes.checkbox'),
  [FieldType.DATE_FIELD]: t('fieldTypes.date'),
  [FieldType.PHONE_NUMBER_FIELD]: t('fieldTypes.phone'),
  [FieldType.URL_FIELD]: t('fieldTypes.url'),
  [FieldType.TIME_FIELD]: t('fieldTypes.time'),
  [FieldType.YES_NO_FIELD]: t('fieldTypes.yesNo'),
  [FieldType.SLIDER_FIELD]: t('fieldTypes.slider'),
  [FieldType.IMAGE_CHOICE_FIELD]: t('fieldTypes.imageChoice'),
  [FieldType.SIGNATURE_FIELD]: t('fieldTypes.signature'),
  [FieldType.MATRIX_FIELD]: t('fieldTypes.matrix'),
  [FieldType.ADDRESS_FIELD]: t('fieldTypes.address'),
  [FieldType.RANKING_FIELD]: t('fieldTypes.ranking'),
  [FieldType.RATING_FIELD]: t('fieldTypes.rating'),
  [FieldType.HIDDEN_FIELD]: t('fieldTypes.hidden'),
  [FieldType.FORM_FIELD]: t('fieldTypes.formField'),
  [FieldType.RICH_TEXT_FIELD]: t('fieldTypes.richText'),
  [FieldType.FILE_UPLOAD_FIELD]: t('fieldTypes.fileUpload'),
  [FieldType.GRID_FIELD]: t('fieldTypes.columns'),
});

interface FieldSettingsHeaderProps {
  field: FormField;
  saveStatus: FieldSaveStatus;
  isConnected: boolean;
}

const SaveStatusIndicator: React.FC<{ saveStatus: FieldSaveStatus; isConnected: boolean }> = ({
  saveStatus,
  isConnected,
}) => {
  const { t } = useTranslation('fieldSettingsHeader');
  const status = !isConnected ? 'offline' : saveStatus;

  const content: Record<typeof status, React.ReactNode> = {
    idle: null,
    pending: (
      <span className="flex items-center gap-1 text-muted-foreground">
        <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
        {t('status.saving')}
      </span>
    ),
    saved: (
      <span className="flex items-center gap-1 text-muted-foreground">
        <Check className="w-3 h-3 text-green-600" aria-hidden="true" />
        {t('status.saved')}
      </span>
    ),
    invalid: (
      <span className="flex items-center gap-1 text-destructive">
        <AlertCircle className="w-3 h-3" aria-hidden="true" />
        {t('status.invalid')}
      </span>
    ),
    offline: (
      <span className="flex items-center gap-1 text-yellow-700 dark:text-yellow-400">
        <CloudOff className="w-3 h-3" aria-hidden="true" />
        {t('status.offline')}
      </span>
    ),
  };

  return (
    <div
      data-testid="field-settings-save-status"
      data-status={status}
      role="status"
      aria-live="polite"
      className="flex items-center justify-end min-w-[120px] text-xs font-medium"
    >
      {content[status]}
    </div>
  );
};

export const FieldSettingsHeader: React.FC<FieldSettingsHeaderProps> = ({
  field,
  saveStatus,
  isConnected,
}) => {
  const { t } = useTranslation('fieldSettingsHeader');
  const fieldTypeLabels = getFieldTypeLabels(t);

  return (
    <div
      data-testid="field-settings-header"
      className="flex-shrink-0 border-b border-[var(--tf-border-medium)] dark:border-gray-700 p-4 bg-white dark:bg-gray-900"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <div className="p-2 bg-background dark:bg-gray-800 rounded-lg text-foreground dark:text-gray-400">
            <FieldTypeIcon type={field.type} />
          </div>
          <div>
            <h3 className="text-sm font-medium text-primary dark:text-white">
              {(fieldTypeLabels as any)[field.type] || 'Field'}{' '}
              {t('header.settings')}
            </h3>
            <p className="text-xs text-muted-foreground dark:text-gray-400">
              {t('header.configure')}
            </p>
          </div>
        </div>

        <SaveStatusIndicator saveStatus={saveStatus} isConnected={isConnected} />
      </div>
    </div>
  );
};
