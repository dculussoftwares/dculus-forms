import React from 'react';
import {
  TimeField,
  type TimeFieldFormData,
} from '@dculus/types';
import { Controller, useWatch, type FieldErrors } from 'react-hook-form';
import { Settings } from 'lucide-react';
import { Label, Checkbox, ToggleGroup, ToggleGroupItem, TimeInput } from '@dculus/ui';
import { useFieldEditor, useTranslation } from '../../../hooks';
import {
  ValidationSummary,
  FieldSettingsHeader,
  FormInputField,
  ErrorMessage,
  useFieldSettingsConstants,
} from '../field-settings';

interface TimeFieldSettingsProps {
  field: TimeField | null;
  isConnected: boolean;
  isReadOnly?: boolean;
  onUpdate?: (updates: Record<string, any>, fieldId: string) => void;
  onFieldSwitch?: () => void;
}

const toggleItemClass =
  'h-8 flex-1 rounded-md border border-input px-3 text-xs data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground';

/** Settings for TIME_FIELD: display format (12-hour / 24-hour), an optional allowed window (a start after the end wraps past midnight) and a default time. */
export const TimeFieldSettings: React.FC<TimeFieldSettingsProps> = ({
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

  const { control } = form;

  const errors = formErrors as FieldErrors<TimeFieldFormData>;
  const timeLabels = {
    hour: t('timeInput.hour'),
    minute: t('timeInput.minute'),
    period: t('timeInput.period'),
    am: t('timeInput.am'),
    pm: t('timeInput.pm'),
  };
  const watched = useWatch({ control }) as Partial<TimeFieldFormData>;
  const timeFormat = watched?.timeFormat === '24h' ? '24h' : '12h';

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
              {t('sectionTitles.timeSettings')}
            </h4>

            <div className={constants.CSS_CLASSES.INPUT_SPACING} data-testid="time-format-setting">
              <Label className={constants.CSS_CLASSES.LABEL_STYLE}>{t('labels.timeFormat')}</Label>
              <Controller
                name="timeFormat"
                control={control}
                render={({ field: cf }) => (
                  <ToggleGroup
                    type="single"
                    value={timeFormat}
                    onValueChange={(next) => {
                      // A radio-like group: ignore the empty value Radix emits on re-click
                      if (next) cf.onChange(next);
                    }}
                    disabled={!isEditable}
                    className="w-full gap-2"
                  >
                    <ToggleGroupItem value="12h" className={toggleItemClass} data-testid="time-format-12h">
                      {t('timeFormat.12h')}
                    </ToggleGroupItem>
                    <ToggleGroupItem value="24h" className={toggleItemClass} data-testid="time-format-24h">
                      {t('timeFormat.24h')}
                    </ToggleGroupItem>
                  </ToggleGroup>
                )}
              />
            </div>

            {(['minTime', 'maxTime'] as const).map((name) => (
              <div
                key={name}
                data-settings-field
                data-field-path={name}
                className={constants.CSS_CLASSES.INPUT_SPACING}
                data-testid={name === 'minTime' ? 'time-min-setting' : 'time-max-setting'}
              >
                <Label className={constants.CSS_CLASSES.LABEL_STYLE}>
                  {name === 'minTime' ? t('labels.timeMin') : t('labels.timeMax')}
                </Label>
                <Controller
                  name={name}
                  control={control}
                  render={({ field: cf }) => (
                    <TimeInput
                      value={(cf.value as string) || ''}
                      onChange={(next) => cf.onChange(next || undefined)}
                      onBlur={cf.onBlur}
                      timeFormat={timeFormat}
                      disabled={!isEditable}
                      error={!!errors[name]}
                      labels={timeLabels}
                    />
                  )}
                />
                <ErrorMessage error={errors[name]} />
              </div>
            ))}
            <p className="text-xs text-muted-foreground">{t('timeSettings.wrapNote')}</p>

            <div
              data-settings-field
              data-field-path="defaultValue"
              className={constants.CSS_CLASSES.INPUT_SPACING}
              data-testid="time-default-setting"
            >
              <Label className={constants.CSS_CLASSES.LABEL_STYLE}>{constants.LABELS.DEFAULT_VALUE}</Label>
              <Controller
                name="defaultValue"
                control={control}
                render={({ field: cf }) => (
                  <TimeInput
                    value={(cf.value as string) || ''}
                    onChange={(next) => cf.onChange(next || '')}
                    onBlur={cf.onBlur}
                    timeFormat={timeFormat}
                    disabled={!isEditable}
                    error={!!errors.defaultValue}
                    labels={timeLabels}
                  />
                )}
              />
              <ErrorMessage error={errors.defaultValue} />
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

          <div className="pb-4"></div>

          <ValidationSummary errors={formErrors} />
        </form>
      </div>
    </div>
  );
};

export default TimeFieldSettings;
