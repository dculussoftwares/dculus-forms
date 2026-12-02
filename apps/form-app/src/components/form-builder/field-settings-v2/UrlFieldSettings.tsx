import React from 'react';
import {
  UrlField,
  type UrlFieldFormData,
} from '@dculus/types';
import { Controller, type FieldErrors } from 'react-hook-form';
import { Settings } from 'lucide-react';
import { Label, Checkbox } from '@dculus/ui';
import { useFieldEditor, useTranslation } from '../../../hooks';
import {
  ValidationSummary,
  FieldSettingsHeader,
  FormInputField,
  useFieldSettingsConstants,
} from '../field-settings';
import { useQuizMode } from '../../../contexts/QuizModeContext';
import { GradingSettings } from './GradingSettings';

interface UrlFieldSettingsProps {
  field: UrlField | null;
  isConnected: boolean;
  isReadOnly?: boolean;
  onUpdate?: (updates: Record<string, any>, fieldId: string) => void;
  onFieldSwitch?: () => void;
}

/** Settings for URL_FIELD: label, hint, placeholder, an optional default web address, required and (quiz mode) an answer key. */
export const UrlFieldSettings: React.FC<UrlFieldSettingsProps> = ({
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

  const errors = formErrors as FieldErrors<UrlFieldFormData>;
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

            <FormInputField
              name="placeholder"
              label={constants.LABELS.PLACEHOLDER}
              placeholder={constants.PLACEHOLDERS.PLACEHOLDER_TEXT}
              control={control}
              error={errors.placeholder}
              disabled={!isEditable}
            />

            <div data-settings-field data-field-path="defaultValue" data-testid="url-default-setting">
              <FormInputField
                name="defaultValue"
                label={constants.LABELS.DEFAULT_VALUE}
                placeholder={t('placeholders.urlDefaultValue')}
                control={control}
                error={errors.defaultValue}
                disabled={!isEditable}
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

export default UrlFieldSettings;
