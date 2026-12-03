import React from 'react';
import {
  SliderField,
  SLIDER_MAX_STEPS,
  type SliderFieldFormData,
} from '@dculus/types';
import { Controller, type FieldErrors } from 'react-hook-form';
import { Settings } from 'lucide-react';
import { Label, Checkbox, Input, Switch } from '@dculus/ui';
import { useFieldEditor, useTranslation } from '../../../hooks';
import {
  ValidationSummary,
  FieldSettingsHeader,
  FormInputField,
  ErrorMessage,
  useFieldSettingsConstants,
} from '../field-settings';
import { useQuizMode } from '../../../contexts/QuizModeContext';
import { GradingSettings } from './GradingSettings';

interface SliderFieldSettingsProps {
  field: SliderField | null;
  isConnected: boolean;
  isReadOnly?: boolean;
  onUpdate?: (updates: Record<string, any>, fieldId: string) => void;
  onFieldSwitch?: () => void;
}

/** A blank number input is "no value" (the schema then reports it) rather than 0. */
const toNumber = (raw: string): number | undefined => (raw.trim() === '' ? undefined : Number(raw));

/**
 * Settings for SLIDER_FIELD: range, step, an optional starting value, end labels,
 * whether the chosen number is shown, and (quiz mode) a numeric answer key.
 */
export const SliderFieldSettings: React.FC<SliderFieldSettingsProps> = ({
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

  const { control, watch, setValue } = form;
  const errors = formErrors as FieldErrors<SliderFieldFormData>;
  const { enabled: isQuizModeEnabled } = useQuizMode();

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

  const numberControl = (
    name: 'minValue' | 'maxValue' | 'step' | 'defaultValue',
    testId: string,
    label: string,
    options: { placeholder?: string } = {}
  ) => (
    <div
      data-settings-field
      data-field-path={name}
      className={constants.CSS_CLASSES.INPUT_SPACING}
      data-testid={testId}
    >
      <Label htmlFor={`slider-${name}`} className={constants.CSS_CLASSES.LABEL_STYLE}>{label}</Label>
      <Controller
        name={name}
        control={control}
        render={({ field: cf }) => (
          <Input
            id={`slider-${name}`}
            type="number"
            inputMode="decimal"
            step="any"
            placeholder={options.placeholder}
            value={
              cf.value === undefined || cf.value === null || Number.isNaN(cf.value)
                ? ''
                : String(cf.value)
            }
            onChange={(e) =>
              cf.onChange(name === 'defaultValue' ? e.target.value : toNumber(e.target.value))
            }
            onBlur={cf.onBlur}
            disabled={!isEditable}
          />
        )}
      />
      <ErrorMessage error={errors[name]} />
    </div>
  );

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
          <div className={constants.CSS_CLASSES.SECTION_SPACING}>
            <h4 className={constants.CSS_CLASSES.SECTION_TITLE}>
              {constants.SECTION_TITLES.BASIC_SETTINGS}
            </h4>

            <FormInputField
              name="label"
              recallFieldId={field.id}
              label={constants.LABELS.LABEL}
              placeholder={constants.PLACEHOLDERS.FIELD_LABEL}
              multiline={true}
              rows={2}
              control={control}
              error={errors.label}
              disabled={!isEditable}
            />

            <FormInputField
              name="hint"
              recallFieldId={field.id}
              label={constants.LABELS.HELP_TEXT}
              placeholder={constants.PLACEHOLDERS.HELP_TEXT}
              multiline={true}
              rows={2}
              control={control}
              error={errors.hint}
              disabled={!isEditable}
            />
          </div>

          <div className={constants.CSS_CLASSES.SECTION_SPACING}>
            <h4 className={constants.CSS_CLASSES.SECTION_TITLE}>
              {t('sectionTitles.sliderSettings')}
            </h4>

            <div className="grid grid-cols-2 gap-3">
              {numberControl('minValue', 'slider-min-setting', t('labels.sliderMin'))}
              {numberControl('maxValue', 'slider-max-setting', t('labels.sliderMax'))}
            </div>
            {numberControl('step', 'slider-step-setting', t('labels.sliderStep'))}
            <p className="text-xs text-muted-foreground">
              {t('sliderSettings.stepHint', { values: { max: SLIDER_MAX_STEPS } })}
            </p>
            {numberControl('defaultValue', 'slider-default-setting', constants.LABELS.DEFAULT_VALUE, {
              placeholder: t('placeholders.sliderDefaultValue'),
            })}

            <div data-testid="slider-low-label-setting">
              <FormInputField
                name="lowLabel"
                label={t('labels.sliderLowLabel')}
                placeholder={t('placeholders.sliderLowLabel')}
                control={control}
                error={errors.lowLabel}
                disabled={!isEditable}
              />
            </div>
            <div data-testid="slider-high-label-setting">
              <FormInputField
                name="highLabel"
                label={t('labels.sliderHighLabel')}
                placeholder={t('placeholders.sliderHighLabel')}
                control={control}
                error={errors.highLabel}
                disabled={!isEditable}
              />
            </div>

            <div
              className="flex items-center justify-between gap-3"
              data-testid="slider-show-value-setting"
            >
              <Label htmlFor="slider-show-value" className={constants.CSS_CLASSES.LABEL_STYLE}>
                {t('labels.sliderShowValue')}
              </Label>
              <Controller
                name="showValue"
                control={control}
                render={({ field: cf }) => (
                  <Switch
                    id="slider-show-value"
                    checked={cf.value !== false}
                    onCheckedChange={cf.onChange}
                    disabled={!isEditable}
                  />
                )}
              />
            </div>
          </div>

          <div className={constants.CSS_CLASSES.SECTION_SPACING}>
            <h4 className={constants.CSS_CLASSES.SECTION_TITLE}>
              {constants.SECTION_TITLES.VALIDATION}
            </h4>

            <div className="flex items-center space-x-2">
              <Controller
                name="required"
                control={control}
                render={({ field: controllerField }) => (
                  <Checkbox
                    id="field-required"
                    checked={controllerField.value || false}
                    onCheckedChange={controllerField.onChange}
                    disabled={!isEditable}
                  />
                )}
              />
              <Label htmlFor="field-required" className={constants.CSS_CLASSES.LABEL_STYLE}>
                {constants.LABELS.REQUIRED_FIELD}
              </Label>
            </div>
          </div>

          {isQuizModeEnabled && (
            <GradingSettings
              fieldType={field.type}
              watch={watch as any}
              setValue={setValue as any}
              errors={formErrors as any}
              isEditable={isEditable}
            />
          )}

          <div className="pb-4"></div>

          <ValidationSummary errors={formErrors} />
        </form>
      </div>
    </div>
  );
};

export default SliderFieldSettings;
