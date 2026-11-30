import React from 'react';
import {
  HiddenField,
  UTM_PARAM_NAMES,
  canPrefillFromLink,
  getPrefillParamName,
  normalizeHiddenParamName,
  type HiddenFieldFormData,
} from '@dculus/types';
import { useWatch, type FieldErrors } from 'react-hook-form';
import { AlertTriangle, EyeOff, Settings } from 'lucide-react';
import { Button } from '@dculus/ui';
import { useFieldEditor, useTranslation } from '../../../hooks';
import { useFormBuilderStore } from '../../../store/useFormBuilderStore';
import {
  ValidationSummary,
  FieldSettingsHeader,
  FormInputField,
  useFieldSettingsConstants,
} from '../field-settings';

interface HiddenFieldSettingsProps {
  field: HiddenField | null;
  isConnected: boolean;
  isReadOnly?: boolean;
  onUpdate?: (updates: Record<string, any>, fieldId: string) => void;
  onFieldSwitch?: () => void;
}

/** One-click names: the campaign tags plus a generic referral code. */
const SUGGESTED_PARAM_NAMES = [...UTM_PARAM_NAMES, 'ref'];

/**
 * Settings for HIDDEN_FIELD: its name (the column in responses), the URL
 * parameter that fills it and a fallback value. There is no "required": the
 * respondent never sees the field.
 */
export const HiddenFieldSettings: React.FC<HiddenFieldSettingsProps> = ({
  field,
  isConnected,
  isReadOnly = false,
  onUpdate,
  onFieldSwitch: _onFieldSwitch,
}) => {
  const constants = useFieldSettingsConstants();
  const { t } = useTranslation('fieldSettingsConstants');
  const isEditable = isConnected && !isReadOnly;
  const {
    form,
    errors: formErrors,
    saveStatus,
    handleSave,
  } = useFieldEditor({
    field,
    enabled: isEditable && !!onUpdate,
    onSave: (updates, fieldId) => onUpdate?.(updates, fieldId),
  });

  const { control, setValue } = form;
  const errors = formErrors as FieldErrors<HiddenFieldFormData>;
  const watched = useWatch({ control }) as Partial<HiddenFieldFormData>;
  const pages = useFormBuilderStore((state) => state.pages);

  const effectiveParam = normalizeHiddenParamName(watched?.paramName) ?? field?.id ?? '';
  // Another field already listens to this link key: a link can't fill both
  const clashingField = field
    ? pages
        .flatMap((page) => page.fields)
        .find(
          (other) =>
            other.id !== field.id &&
            canPrefillFromLink(other) &&
            getPrefillParamName(other).toLowerCase() === effectiveParam.toLowerCase()
        )
    : undefined;

  if (!field) {
    return (
      <div className="h-full flex items-center justify-center text-muted-foreground dark:text-gray-400">
        <div className="text-center">
          <Settings className="w-8 h-8 mx-auto mb-2 opacity-50" />
          <p className="text-sm">{constants.INFO_MESSAGES.SELECT_FIELD_TO_EDIT}</p>
        </div>
      </div>
    );
  }

  const exampleValue = watched?.defaultValue || t('hiddenSettings.exampleValue');

  return (
    <div className="h-full flex flex-col">
      <FieldSettingsHeader field={field} saveStatus={saveStatus} isConnected={isConnected} />

      <div className="flex-1 overflow-y-auto">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSave();
          }}
          className="p-4 space-y-6"
        >
          <div
            className="flex items-start gap-3 rounded-xl border border-dashed border-[var(--tf-border-strong)] p-3"
            data-testid="hidden-field-notice"
          >
            <div className="bg-blue-50 dark:bg-blue-950/40 p-2 rounded-lg shrink-0">
              <EyeOff className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            </div>
            <p className="text-xs text-muted-foreground">{t('hiddenSettings.notice')}</p>
          </div>

          {/* Basic Settings */}
          <div className={constants.CSS_CLASSES.SECTION_SPACING}>
            <h4 className={constants.CSS_CLASSES.SECTION_TITLE}>
              {constants.SECTION_TITLES.BASIC_SETTINGS}
            </h4>

            <FormInputField
              name="label"
              label={t('labels.hiddenFieldName')}
              placeholder={t('placeholders.hiddenFieldName')}
              control={control}
              error={errors.label}
              disabled={!isEditable}
            />
            <p className="text-xs text-muted-foreground -mt-2">{t('hiddenSettings.nameHelp')}</p>
          </div>

          {/* URL parameter */}
          <div className={constants.CSS_CLASSES.SECTION_SPACING}>
            <h4 className={constants.CSS_CLASSES.SECTION_TITLE}>
              {t('sectionTitles.hiddenSettings')}
            </h4>

            <div data-testid="hidden-param-setting">
              <FormInputField
                name="paramName"
                label={t('labels.hiddenParamName')}
                placeholder={field.id}
                control={control}
                error={errors.paramName}
                disabled={!isEditable}
              />
            </div>

            {clashingField && (
              <div
                className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200"
                data-testid="hidden-param-collision"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {t('hiddenSettings.paramCollision', {
                    values: { field: (clashingField as { label?: string }).label || clashingField.id },
                  })}
                </span>
              </div>
            )}

            <div className="flex flex-wrap gap-1.5" data-testid="hidden-param-suggestions">
              {SUGGESTED_PARAM_NAMES.map((name) => (
                <Button
                  key={name}
                  type="button"
                  size="sm"
                  variant={watched?.paramName === name ? 'default' : 'outline'}
                  className="h-7 px-2 font-mono text-xs"
                  disabled={!isEditable}
                  onClick={() => setValue('paramName', name, { shouldDirty: true, shouldValidate: true })}
                  data-testid={`hidden-param-suggestion-${name}`}
                >
                  {name}
                </Button>
              ))}
            </div>

            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">{t('hiddenSettings.exampleLabel')}</p>
              <code
                className="block break-all rounded-md bg-muted px-2 py-1.5 font-mono text-xs text-foreground"
                data-testid="hidden-param-example"
              >
                …?{effectiveParam}={encodeURIComponent(exampleValue)}
              </code>
            </div>

            <FormInputField
              name="defaultValue"
              label={t('labels.hiddenDefaultValue')}
              placeholder={t('placeholders.hiddenDefaultValue')}
              control={control}
              error={errors.defaultValue}
              disabled={!isEditable}
            />
            <p className="text-xs text-muted-foreground -mt-2">{t('hiddenSettings.defaultHelp')}</p>
          </div>

          <div className="pb-4"></div>

          <ValidationSummary errors={formErrors} />
        </form>
      </div>
    </div>
  );
};

export default HiddenFieldSettings;
